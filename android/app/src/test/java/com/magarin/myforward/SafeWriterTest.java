package com.magarin.myforward;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Deque;

public class SafeWriterTest {

    private static final String NEW = "新しい控え";
    private static final String OLD = "前に書き出した、もっと長い控え";
    private static final long HOUR = 60 * 60 * 1000;

    private enum Write {
        /** 開くこともできない */
        REFUSED,
        /** 途中で書けなくなる */
        BROKEN,
        /** 保存先のアプリが落ちる */
        CRASHED,
        /** 書き終わったかを確かめるところで、書けていないと分かる。読み返せば書いたものが見える */
        UNSYNCED,
        /** 途中までしか書けていないのに、何も言わない */
        CUT,
        /** 前の中身が消えず、長かったぶんが後ろに残る */
        TAIL,
        /** 閉じたあと、少したってから中身が変わる */
        LATE,
        /** 閉じたあと、いつまでも前の中身が見える */
        PENDING,
        /** 閉じたあと、いつまでも空に見える */
        PENDING_EMPTY,
        OK
    }

    /** 選ばれた場所の代わり。開いた時点で前の中身は消える */
    private static class Place implements SafeWriter.Target {
        String content;
        /** 読めなくなるまでの回数。数を減らせば、途中から読めない場所になる */
        int reads = Integer.MAX_VALUE;
        long size = SafeWriter.UNKNOWN;
        long modifiedAt = SafeWriter.UNKNOWN;
        int waits = 0;
        private String late;
        final Deque<Write> writes = new ArrayDeque<>();

        Place(String content, Write... writes) {
            this.content = content;
            this.writes.addAll(Arrays.asList(writes));
        }

        @Override
        public InputStream read() throws IOException {
            if (reads-- <= 0) throw new IOException("読めない");
            return new ByteArrayInputStream(content.getBytes(StandardCharsets.UTF_8));
        }

        @Override
        public long size() {
            return size;
        }

        @Override
        public long modifiedAt() {
            return modifiedAt;
        }

        @Override
        public OutputStream write() throws IOException {
            Write next = writes.pop();
            if (next == Write.REFUSED) throw new IOException("開けない");
            String before = content;
            if (next != Write.LATE && next != Write.PENDING) content = "";
            return new ByteArrayOutputStream() {
                @Override
                public void flush() throws IOException {
                    if (next == Write.CRASHED) throw new IllegalStateException("落ちた");
                    if (next == Write.UNSYNCED) throw new IOException("書けていない");
                }

                @Override
                public void close() throws IOException {
                    String all = new String(toByteArray(), StandardCharsets.UTF_8);
                    if (next == Write.OK || next == Write.UNSYNCED) content = all;
                    if (next == Write.LATE) late = all;
                    if (next == Write.TAIL) content = all + before.substring(all.length());
                    if (next == Write.CUT || next == Write.BROKEN) content = all.substring(0, 1);
                    if (next == Write.BROKEN) throw new IOException("空きが無い");
                }
            };
        }

        @Override
        public void delete() {
            content = null;
        }

        @Override
        public void settle(int attempt) {
            waits = attempt;
            if (attempt == 4 && late != null) content = late;
        }
    }

    @Rule
    public final TemporaryFolder device = new TemporaryFolder();

    private File source;
    private File shelter;

    @Before
    public void 書くものを用意する() throws IOException {
        source = device.newFile("backup.json");
        Files.write(source.toPath(), NEW.getBytes(StandardCharsets.UTF_8));
        shelter = new File(device.newFolder("backups"), "kept.json");
    }

    @After
    public void 写しかけのものを残さない() {
        assertFalse(new File(shelter.getPath() + SafeWriter.PART).exists());
    }

    private boolean write(Place place) throws IOException {
        return SafeWriter.write(source, place, shelter);
    }

    private String failureOf(Place place) {
        return assertThrows(SafeWriter.Failure.class, () -> write(place)).getMessage();
    }

    private static long sizeOf(String text) {
        return text.getBytes(StandardCharsets.UTF_8).length;
    }

    private String kept() throws IOException {
        return shelter.exists() ? new String(Files.readAllBytes(shelter.toPath()), StandardCharsets.UTF_8) : null;
    }

    // ─── 書けた ───

    @Test
    public void 新しいファイルにも_前のファイルの上にも書ける() throws IOException {
        for (String before : new String[] { "", OLD }) {
            Place place = new Place(before, Write.OK);
            place.size = sizeOf(before);
            assertTrue(write(place));
            assertEquals(NEW, place.content);
            assertNull(kept());
            assertEquals("すぐに読めれば待たない", 0, place.waits);
        }
    }

    @Test
    public void 閉じたあとに書き込みを済ませる保存先は_待ってから確かめる() throws IOException {
        Place place = new Place(OLD, Write.LATE);
        assertTrue(write(place));
        assertEquals(NEW, place.content);
        assertNull(kept());
    }

    @Test
    public void 読み返せなければ_確かめていないと答え_前の中身を手元に残す() throws IOException {
        Place place = new Place(OLD, Write.OK);
        place.size = sizeOf(OLD);
        place.reads = 1;
        assertFalse(write(place));
        assertEquals(NEW, place.content);
        assertEquals(OLD, kept());
    }

    @Test
    public void 作ったばかりでまだ読めない保存先にも書ける() throws IOException {
        Place empty = new Place("", Write.OK);
        empty.size = 0;
        Place unknown = new Place("", Write.OK);
        unknown.modifiedAt = source.lastModified();
        for (Place place : new Place[] { empty, unknown }) {
            place.reads = 0;
            assertFalse(write(place));
            assertEquals(NEW, place.content);
            assertNull(kept());
        }
    }

    @Test
    public void まだ反映されていないだけなら_書けていないとは言わず_前の中身を手元に残す() throws IOException {
        for (Write how : new Write[] { Write.PENDING, Write.PENDING_EMPTY }) {
            assertFalse(write(new Place(OLD, how)));
            assertEquals(OLD, kept());
        }
    }

    // ─── 書けたように見えて、中身が違う ───

    @Test
    public void 何も言わずに途中で切れたら_保存したことにしない() throws IOException {
        for (Write how : new Write[] { Write.CUT, Write.TAIL }) {
            String message = failureOf(new Place(OLD, how));
            assertTrue(message, message.contains("内容が一致しませんでした"));
            assertTrue(message, message.contains(SafeWriter.KEPT));
            assertEquals(OLD, kept());
        }
        assertTrue(shelter.delete());

        String message = failureOf(new Place("", Write.CUT));
        assertFalse("前の中身が無ければ、残したとは言わない", message.contains(SafeWriter.KEPT));
        assertNull(kept());
    }

    // ─── 書けない ───

    @Test
    public void 上書きの途中で書けなくなったら_前の中身に戻す() throws IOException {
        for (Write how : new Write[] { Write.BROKEN, Write.CRASHED, Write.UNSYNCED }) {
            Place place = new Place(OLD, how, Write.OK);
            String message = failureOf(place);
            assertTrue(message, message.contains("変更されていません"));
            assertEquals(OLD, place.content);
            assertNull(kept());
        }
    }

    @Test
    public void 前の中身に戻せなければ_手元に残してその場所を知らせる() throws IOException {
        for (Write again : new Write[] { Write.BROKEN, Write.CRASHED, Write.UNSYNCED, Write.REFUSED, Write.CUT }) {
            String message = failureOf(new Place(OLD, Write.BROKEN, again));
            assertTrue(message, message.contains(SafeWriter.KEPT));
            assertEquals(OLD, kept());
        }
    }

    @Test
    public void 戻したつもりでも読み返せなければ_手元に残す() throws IOException {
        Place place = new Place(OLD, Write.BROKEN, Write.OK);
        place.size = sizeOf(OLD);
        place.reads = 1;
        assertTrue(failureOf(place).contains(SafeWriter.KEPT));
        assertEquals(OLD, kept());
    }

    @Test
    public void 開けなければ_前の中身には触れない() throws IOException {
        Place place = new Place(OLD, Write.REFUSED);
        assertTrue(failureOf(place).contains("変更されていません"));
        assertEquals(OLD, place.content);
        assertNull(kept());
    }

    @Test
    public void 新しいファイルに書けなければ_空や途中までのファイルを残さない() throws IOException {
        for (Write how : new Write[] { Write.REFUSED, Write.BROKEN }) {
            Place place = new Place("", how);
            assertEquals("選択した場所に書き込めませんでした", failureOf(place));
            assertNull(place.content);
            assertNull(kept());
        }
    }

    @Test
    public void 書くものが無ければ_前の中身はそのまま_新しい空のファイルは消す() throws IOException {
        assertTrue(source.delete());
        Place previous = new Place(OLD);
        failureOf(previous);
        assertEquals(OLD, previous.content);
        assertNull(kept());

        Place created = new Place("");
        assertEquals("保存するファイルが見つかりません", failureOf(created));
        assertNull(created.content);
    }

    /** 消してよいのは、書き始めたか、空だと確かめたときだけ */
    @Test
    public void 中身を確かめられず_開けてもいないファイルは消さない() throws IOException {
        Place created = new Place(OLD, Write.REFUSED);
        created.modifiedAt = source.lastModified();
        created.reads = 0;
        failureOf(created);
        assertEquals(OLD, created.content);

        // 書くものが無い（保存先を選んでいる間に消された）
        assertTrue(source.delete());
        Place previous = new Place(OLD);
        previous.modifiedAt = System.currentTimeMillis() - 30 * 24 * HOUR;
        previous.reads = 0;
        assertEquals("保存するファイルが見つかりません", failureOf(previous));
        assertEquals(OLD, previous.content);
    }

    // ─── 前の中身を先に控えられない。書き始めない（writes が空なので、書けば落ちる） ───

    private void assertNotStarted(Place place) throws IOException {
        String before = place.content;
        String message = failureOf(place);
        assertTrue(message, message.contains("書き込みを中止しました"));
        assertEquals(before, place.content);
        assertNull(kept());
    }

    @Test
    public void 前からあるファイルを読めなければ_書き始めない() throws IOException {
        Place sized = new Place(OLD);
        sized.size = 100;
        sized.modifiedAt = source.lastModified();
        // 大きさは分からないが、書き出しを始める前からある
        Place older = new Place(OLD);
        older.modifiedAt = source.lastModified() - HOUR;
        // 新しいのか前からあるのか、何も分からない
        Place unknown = new Place(OLD);
        for (Place place : new Place[] { sized, older, unknown }) {
            place.reads = 0;
            assertNotStarted(place);
        }
    }

    @Test
    public void 手元に置く場所が無ければ_書き始めない() throws IOException {
        shelter = new File(device.getRoot(), "無い場所/kept.json");
        assertNotStarted(new Place(OLD));

        // 写せても、退避先の名前にできない
        shelter = device.newFolder("ふさがった場所");
        assertTrue(new File(shelter, "中身").createNewFile());
        Place place = new Place(OLD);
        assertTrue(failureOf(place).contains("書き込みを中止しました"));
        assertEquals(OLD, place.content);
    }

    @Test
    public void 途中までしか読めなければ_書き始めない() throws IOException {
        for (long size : new long[] { sizeOf(OLD), SafeWriter.UNKNOWN }) {
            for (int length : new int[] { 0, 2 }) {
                // 1 回目は何も言わずに途中で切れ、読み直すと続きがある
                Place place = new Place(OLD) {
                    private int times = 0;

                    @Override
                    public InputStream read() {
                        String now = times++ == 0 ? content.substring(0, length) : content;
                        return new ByteArrayInputStream(now.getBytes(StandardCharsets.UTF_8));
                    }
                };
                place.size = size;
                assertNotStarted(place);
            }
        }

        Place empty = new Place("");
        empty.size = 100;
        assertNotStarted(empty);
    }

    @Test
    public void 聞いた大きさが古いだけなら_読めたほうを信じて書く() throws IOException {
        Place place = new Place(OLD, Write.OK);
        place.size = 100_000;
        assertTrue(write(place));
        assertEquals(NEW, place.content);
        assertNull(kept());
    }
}
