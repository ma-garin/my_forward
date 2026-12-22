package com.magarin.myforward;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * 利用者が選んだ場所にファイルを書く。書けなかったときに、そこに前からあった中身を失わせない。
 *
 * 前に書き出したファイルを選んで上書きすると、開いた時点で前の中身は消える。それが唯一の
 * 控えのこともあるので、先に手元へ退避し、途中で失敗したら書き戻す。
 */
final class SafeWriter {

    /** 書き込む相手（端末では、選ばれた場所） */
    interface Target {
        /** 今の中身。作ったばかりで、まだ読めない保存先では null */
        InputStream read() throws IOException;

        /** 前の中身を消して書き始める */
        OutputStream write() throws IOException;

        /** ファイルごと消す */
        void delete();
    }

    /** 書けず、前からあった中身も戻せなかった */
    static final class PreviousLostException extends IOException {
        PreviousLostException(Throwable cause) {
            super(cause);
        }
    }

    private static final long UNKNOWN = -1;

    private SafeWriter() {}

    /** @param shelter 前からあった中身の退避先。終われば消す */
    static void write(File source, Target target, File shelter) throws IOException {
        long previous = UNKNOWN;
        boolean opened = false;
        try {
            previous = keep(target.read(), shelter);
            try (InputStream in = new FileInputStream(source); OutputStream out = target.write()) {
                opened = true;
                pump(in, out);
            }
        } catch (IOException | RuntimeException e) {
            if (previous > 0) {
                if (opened) restore(shelter, target, e);
            } else if (previous == 0 || opened) {
                // 空のファイルや途中までのファイルを、使える控えだと思わせない
                target.delete();
            }
            throw e;
        } finally {
            shelter.delete();
        }
    }

    /** 今の中身を手元に写し、その大きさを返す */
    private static long keep(InputStream current, File shelter) throws IOException {
        if (current == null) return UNKNOWN;
        try (InputStream in = current; OutputStream out = new FileOutputStream(shelter)) {
            return pump(in, out);
        }
    }

    private static void restore(File shelter, Target target, Exception cause) throws PreviousLostException {
        try (InputStream in = new FileInputStream(shelter); OutputStream out = target.write()) {
            pump(in, out);
        } catch (IOException | RuntimeException e) {
            cause.addSuppressed(e);
            throw new PreviousLostException(cause);
        }
    }

    private static long pump(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long total = 0;
        for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) {
            out.write(buffer, 0, n);
            total += n;
        }
        return total;
    }
}
