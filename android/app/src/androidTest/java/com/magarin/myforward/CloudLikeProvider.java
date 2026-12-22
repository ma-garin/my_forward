package com.magarin.myforward;

import android.database.Cursor;
import android.database.MatrixCursor;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * クラウドの保存先の代わり（試験用）。エミュレータには Google ドライブのアカウントが無いので、
 * 端末の中の保存先と違うところだけを真似る。
 *
 * - 大きさを教えない
 * - 作ったばかりで中身の無いうちは、開けない
 * - パイプで受け取る（書き終わるのを待つ仕組みが無い）
 * - 閉じたあと、少したってから中身が変わる
 *
 * アプリとは別のプロセスで動くので、アプリのクラスは使わない。
 */
public class CloudLikeProvider extends DocumentsProvider {

    /** 保存先を選ぶ画面に出る名前 */
    static final String TITLE = "試験用クラウド";
    /** 上書きすると途中で通信が切れて、はじめの数文字だけになるファイル */
    static final String BREAKS = "切れるファイル.json";
    /** BREAKS に前からある中身 */
    static final String PREVIOUS = "{\"cc_fixed_jcb\":\"[]\"}";

    private static final String TOP = "top";
    private static final long UPLOAD_MS = 1200;

    /** 名前 → 中身。null は、作ったばかりで中身が無い */
    private final Map<String, byte[]> files = Collections.synchronizedMap(new LinkedHashMap<>());

    @Override
    public boolean onCreate() {
        files.put(BREAKS, PREVIOUS.getBytes(StandardCharsets.UTF_8));
        return true;
    }

    @Override
    public Cursor queryRoots(String[] projection) {
        MatrixCursor table = table(projection, Root.COLUMN_ROOT_ID, Root.COLUMN_FLAGS, Root.COLUMN_ICON,
            Root.COLUMN_TITLE, Root.COLUMN_DOCUMENT_ID);
        table.newRow()
            .add(Root.COLUMN_ROOT_ID, TOP)
            .add(Root.COLUMN_FLAGS, Root.FLAG_SUPPORTS_CREATE)
            .add(Root.COLUMN_ICON, android.R.drawable.ic_menu_upload)
            .add(Root.COLUMN_TITLE, TITLE)
            .add(Root.COLUMN_DOCUMENT_ID, TOP);
        return table;
    }

    @Override
    public Cursor queryDocument(String id, String[] projection) throws FileNotFoundException {
        if (!TOP.equals(id) && !files.containsKey(id)) throw new FileNotFoundException(id);
        MatrixCursor table = documents(projection);
        addTo(table, id);
        return table;
    }

    @Override
    public Cursor queryChildDocuments(String parent, String[] projection, String order) {
        MatrixCursor table = documents(projection);
        synchronized (files) {
            for (String id : files.keySet()) addTo(table, id);
        }
        return table;
    }

    @Override
    public String createDocument(String parent, String type, String name) {
        files.put(name, null);
        return name;
    }

    @Override
    public ParcelFileDescriptor openDocument(String id, String mode, CancellationSignal signal) throws FileNotFoundException {
        byte[] now = files.get(id);
        boolean reading = mode.equals("r");
        if (reading && now == null) throw new FileNotFoundException("まだ中身が無い: " + id);
        ParcelFileDescriptor[] pipe;
        try {
            pipe = ParcelFileDescriptor.createPipe();
        } catch (IOException e) {
            throw new FileNotFoundException(e.toString());
        }
        new Thread(() -> {
            try {
                if (reading) send(now, pipe[1]);
                else receive(id, pipe[0]);
            } catch (IOException e) {
                Log.e("E2E", "試験用クラウド", e);
            }
        }).start();
        return pipe[reading ? 0 : 1];
    }

    private static void send(byte[] body, ParcelFileDescriptor to) throws IOException {
        try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(to)) {
            out.write(body);
        }
    }

    private void receive(String id, ParcelFileDescriptor from) throws IOException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(from)) {
            byte[] buffer = new byte[8192];
            for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) body.write(buffer, 0, n);
        }
        SystemClock.sleep(UPLOAD_MS);
        byte[] all = body.toByteArray();
        files.put(id, id.equals(BREAKS) ? Arrays.copyOf(all, 10) : all);
    }

    private static MatrixCursor table(String[] projection, String... columns) {
        return new MatrixCursor(projection != null ? projection : columns);
    }

    private static MatrixCursor documents(String[] projection) {
        return table(projection, Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
            Document.COLUMN_FLAGS, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED);
    }

    /** 大きさ（COLUMN_SIZE）は入れない */
    private static void addTo(MatrixCursor table, String id) {
        boolean top = id.equals(TOP);
        long age = id.equals(BREAKS) ? TimeUnit.DAYS.toMillis(30) : 0;
        table.newRow()
            .add(Document.COLUMN_DOCUMENT_ID, id)
            .add(Document.COLUMN_DISPLAY_NAME, top ? TITLE : id)
            .add(Document.COLUMN_MIME_TYPE, top ? Document.MIME_TYPE_DIR : "application/json")
            .add(Document.COLUMN_FLAGS, top ? Document.FLAG_DIR_SUPPORTS_CREATE : Document.FLAG_SUPPORTS_WRITE)
            .add(Document.COLUMN_LAST_MODIFIED, System.currentTimeMillis() - age);
    }
}
