package com.magarin.myforward;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;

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

    /** 開くこともできない／途中で書けなくなる／最後まで書ける */
    private enum Write { REFUSED, BROKEN, OK }

    /** 選ばれた場所の代わり。開いた時点で前の中身は消える */
    private static final class Place implements SafeWriter.Target {
        String content;
        boolean readable = true;
        final Deque<Write> writes = new ArrayDeque<>();

        Place(String content, Write... writes) {
            this.content = content;
            this.writes.addAll(Arrays.asList(writes));
        }

        @Override
        public InputStream read() throws IOException {
            if (!readable && content.isEmpty()) return null;
            if (!readable) throw new IOException("読めない");
            return new ByteArrayInputStream(content.getBytes(StandardCharsets.UTF_8));
        }

        @Override
        public OutputStream write() throws IOException {
            Write next = writes.pop();
            if (next == Write.REFUSED) throw new IOException("開けない");
            content = "";
            return new ByteArrayOutputStream() {
                @Override
                public void close() throws IOException {
                    String all = new String(toByteArray(), StandardCharsets.UTF_8);
                    content = next == Write.OK ? all : all.substring(0, 1);
                    if (next == Write.BROKEN) throw new IOException("空きが無い");
                }
            };
        }

        @Override
        public void delete() {
            content = null;
        }
    }

    @Rule
    public final TemporaryFolder cache = new TemporaryFolder();

    private File source;
    private File shelter;

    @Before
    public void 書くものを用意する() throws IOException {
        source = cache.newFile("backup.json");
        Files.write(source.toPath(), "新しい控え".getBytes(StandardCharsets.UTF_8));
        shelter = new File(cache.getRoot(), "backup.json.previous");
    }

    private void write(Place place) throws IOException {
        try {
            SafeWriter.write(source, place, shelter);
        } finally {
            assertFalse("前の中身を手元に残さない", shelter.exists());
        }
    }

    @Test
    public void 新しいファイルにも_前のファイルの上にも書ける() throws IOException {
        for (String before : new String[] { "", "前に書き出した、もっと長い控え" }) {
            Place place = new Place(before, Write.OK);
            write(place);
            assertEquals("新しい控え", place.content);
        }
    }

    @Test
    public void 上書きの途中で書けなくなったら_前の中身に戻す() {
        Place place = new Place("前の控え", Write.BROKEN, Write.OK);
        IOException e = assertThrows(IOException.class, () -> write(place));
        assertEquals("空きが無い", e.getMessage());
        assertEquals("前の控え", place.content);
    }

    @Test
    public void 前の中身に戻せなかったときは_それと分かるように知らせる() {
        for (Write again : new Write[] { Write.BROKEN, Write.REFUSED }) {
            Place place = new Place("前の控え", Write.BROKEN, again);
            assertThrows(SafeWriter.PreviousLostException.class, () -> write(place));
        }
    }

    @Test
    public void 開けなければ_前の中身には触れない() {
        Place place = new Place("前の控え", Write.REFUSED);
        assertThrows(IOException.class, () -> write(place));
        assertEquals("前の控え", place.content);
    }

    @Test
    public void 前の中身を退避できなければ_書き始めない() {
        Place unreadable = new Place("前の控え");
        unreadable.readable = false;
        assertThrows(IOException.class, () -> write(unreadable));
        assertEquals("前の控え", unreadable.content);

        Place place = new Place("前の控え");
        shelter = new File(cache.getRoot(), "無い場所/previous");
        assertThrows(IOException.class, () -> write(place));
        assertEquals("前の控え", place.content);
    }

    @Test
    public void 新しいファイルに書けなければ_空や途中までのファイルを残さない() {
        for (Write how : new Write[] { Write.REFUSED, Write.BROKEN }) {
            Place place = new Place("", how);
            assertThrows(IOException.class, () -> write(place));
            assertNull(place.content);
        }
    }

    @Test
    public void 作ったばかりでまだ読めない保存先にも書ける() throws IOException {
        Place place = new Place("", Write.OK);
        place.readable = false;
        write(place);
        assertEquals("新しい控え", place.content);

        Place broken = new Place("", Write.BROKEN);
        broken.readable = false;
        assertThrows(IOException.class, () -> write(broken));
        assertNull(broken.content);
    }

    @Test
    public void 書くものが無ければ_前の中身はそのまま_新しい空のファイルは消す() {
        source = new File(cache.getRoot(), "無いファイル");
        Place previous = new Place("前の控え");
        assertThrows(IOException.class, () -> write(previous));
        assertEquals("前の控え", previous.content);

        Place created = new Place("");
        assertThrows(IOException.class, () -> write(created));
        assertNull(created.content);
    }
}
