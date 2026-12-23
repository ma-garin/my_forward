package com.magarin.myforward;

import java.io.BufferedInputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.TimeUnit;

/**
 * 利用者が選んだ場所にファイルを書く。書けなかったときに、そこに前からあった中身を失わせない。
 *
 * 前に書き出したファイルを選んで上書きすると、開いた時点で前の中身は消える。それが唯一の
 * 控えのこともあるので、先に手元へ退避する。**退避した中身を消すのは、新しい中身か前の中身が
 * その場所にあると、読み返して確かめられたときだけ。** 書き戻しに失敗したときも、途中で
 * アプリが落とされたときも、退避先に残る。
 */
final class SafeWriter {

    /** 書き込む相手（端末では、選ばれた場所） */
    interface Target {
        /** 今の中身。作ったばかりで中身の無いうちは、読めない保存先がある */
        InputStream read() throws IOException;

        /** 今の大きさ。分からなければ UNKNOWN */
        long size();

        /** 最後に変わった時刻。分からなければ UNKNOWN */
        long modifiedAt();

        /** 前の中身を消して書き始める。戻り値の flush() は、書き終わるまで待ち、書けていなければ投げる */
        OutputStream write() throws IOException;

        /** ファイルごと消す */
        void delete();

        /** 読み返す前に待つ（0 回目から）。閉じたあとに書き込みを済ませる保存先がある */
        void settle(int attempt);
    }

    /** 書き出せなかった。getMessage() は、そのまま利用者に見せる */
    static final class Failure extends IOException {
        Failure(String message, Throwable cause) {
            super(message, cause);
        }
    }

    /** 書き始める前に、その場所にあったもの */
    private enum Before {
        /** 中身があったので、退避した */
        SHELTERED,
        /** 空だった */
        EMPTY,
        /** 読めないが、この書き出しで作ったばかりなので、残すものは無い */
        JUST_CREATED
    }

    static final long UNKNOWN = -1;

    /** 写している途中の退避先に付ける。写し終えたら外れる */
    static final String PART = ".part";

    /** 退避先に中身が残ったときに添える */
    static final String KEPT = "上書き前の内容は、データ管理の「自動バックアップ」に保存しています";

    static final String NO_SOURCE = "保存するファイルが見つかりません";
    private static final String CANNOT_WRITE = "選択した場所に書き込めませんでした";
    private static final String UNTOUCHED = "上書き対象のファイルは変更されていません";
    private static final String CANNOT_READ = "選択したファイルの現在の内容を読み取れないため、書き込みを中止しました。"
        + "ファイルは変更していません。別の保存先を選択するか、「ほかのアプリに送る」を使用してください";
    private static final String CANNOT_KEEP = "上書き対象のファイルの控えを保存できないため、書き込みを中止しました。"
        + "元のファイルは変更していません。別の名前または場所を選択してください";
    private static final String DIFFERENT = "書き込んだファイルの内容が一致しませんでした。別の場所に書き出してください";

    private static final int CHECKS = 5;
    /** 保存先の時計とのずれを見込む */
    private static final long JUST_NOW = TimeUnit.MINUTES.toMillis(10);

    private SafeWriter() {}

    /**
     * @param shelter 前からあった中身の退避先。終わったあとに残っていれば、前の中身はそこにしか無い
     * @return 読み返して、書いたとおりだと確かめられたか。読み返せない・まだ反映されていない保存先では false
     */
    static boolean write(File source, Target target, File shelter) throws Failure {
        Before before = keep(source, target, shelter);
        boolean opened = false;
        try (InputStream in = new FileInputStream(source); OutputStream out = target.write()) {
            opened = true;
            copy(in, out);
        } catch (IOException | RuntimeException e) {
            String why = source.isFile() ? CANNOT_WRITE : NO_SOURCE;
            if (before == Before.SHELTERED) {
                throw new Failure(why + "。" + (putBack(shelter, target, opened) ? UNTOUCHED : KEPT), e);
            }
            // 空のファイルや途中までのファイルを、使える控えだと思わせない。
            // 開けてもいないのに消すのは、空だと確かめたときだけ
            if (opened || before == Before.EMPTY) target.delete();
            throw new Failure(why, e);
        }

        Boolean same = matches(source, target);
        if (Boolean.TRUE.equals(same)) {
            shelter.delete();
            return true;
        }
        // 前の中身か空のままなら、まだ反映されていないだけかもしれない。ほかの中身なら書けていない
        boolean pending = isEmpty(target) || before == Before.SHELTERED && Boolean.TRUE.equals(equalNow(shelter, target));
        if (same != null && !pending) {
            throw new Failure(DIFFERENT + (before == Before.SHELTERED ? "。" + KEPT : ""), null);
        }
        return false;
    }

    /** 前からあった中身を手元に写す */
    private static Before keep(File source, Target target, File shelter) throws Failure {
        long size = target.size();
        InputStream previous;
        try {
            previous = target.read();
        } catch (IOException | RuntimeException e) {
            boolean created = size == UNKNOWN && target.modifiedAt() > source.lastModified() - JUST_NOW;
            if (size == 0 || created) return Before.JUST_CREATED;
            throw new Failure(CANNOT_READ, e);
        }
        // 写し終えてから退避先の名前にする。途中までのものを、使える控えに見せない
        File part = new File(shelter.getPath() + PART);
        try {
            long kept;
            try (InputStream in = previous; FileOutputStream out = new FileOutputStream(part)) {
                kept = copy(in, out);
                out.getFD().sync();
            }
            // 通信が切れても、何も言わずに途中で終わる保存先がある。聞いた大きさと違うとき（分からない
            // ときも）は、もう一度読んで同じなら信じる。中身があるはずなのに空なら、信じない
            boolean whole = kept == size
                || (kept > 0 || size <= 0) && Boolean.TRUE.equals(matches(part, target));
            if (!whole) throw new EOFException(kept + " / " + size);
            if (kept == 0) return Before.EMPTY;
            if (!part.renameTo(shelter)) throw new IOException("退避先を作れない: " + shelter);
            return Before.SHELTERED;
        } catch (IOException | RuntimeException e) {
            throw new Failure(CANNOT_KEEP, e);
        } finally {
            part.delete();
        }
    }

    /** 前の中身が、その場所にある状態に戻す。読み返して確かめられたら退避先を消す */
    private static boolean putBack(File shelter, Target target, boolean opened) {
        if (opened) {
            try (InputStream in = new FileInputStream(shelter); OutputStream out = target.write()) {
                copy(in, out);
            } catch (IOException | RuntimeException e) {
                return false;
            }
        }
        return Boolean.TRUE.equals(matches(shelter, target)) && shelter.delete();
    }

    /** その場所の中身が file と同じか。違っていれば、待って読み直す。読めなければ null */
    private static Boolean matches(File file, Target target) {
        Boolean same = null;
        for (int i = 0; i < CHECKS && !Boolean.TRUE.equals(same); i++) {
            target.settle(i);
            same = equalNow(file, target);
        }
        return same;
    }

    private static Boolean equalNow(File file, Target target) {
        try (InputStream a = new BufferedInputStream(new FileInputStream(file));
             InputStream b = new BufferedInputStream(target.read())) {
            int next;
            do {
                next = a.read();
                if (next != b.read()) return false;
            } while (next >= 0);
            return true;
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    private static boolean isEmpty(Target target) {
        try (InputStream in = target.read()) {
            return in.read() < 0;
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    private static long copy(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long total = 0;
        for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) {
            out.write(buffer, 0, n);
            total += n;
        }
        out.flush();
        return total;
    }
}
