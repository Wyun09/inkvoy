package io.github.deepseekbridge;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.ProviderInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.IBinder;
import android.util.Log;

import moe.shizuku.api.BinderContainer;

public class ShizukuBridgeProvider extends ContentProvider {

    private static final String TAG = "InkvoyShizukuProvider";
    public static final String METHOD_SEND_BINDER = "sendBinder";
    public static final String METHOD_GET_BINDER = "getBinder";
    private static final String EXTRA_BINDER = "moe.shizuku.privileged.api.intent.extra.BINDER";

    @Override
    public void attachInfo(Context context, ProviderInfo info) {
        super.attachInfo(context, info);
        if (info.multiprocess) {
            throw new IllegalStateException("android:multiprocess must be false");
        }
        if (!info.exported) {
            throw new IllegalStateException("android:exported must be true");
        }
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Bundle call(String method, String arg, Bundle extras) {
        if (extras == null) {
            return null;
        }
        extras.setClassLoader(BinderContainer.class.getClassLoader());
        Bundle reply = new Bundle();
        if (METHOD_SEND_BINDER.equals(method)) {
            handleSendBinder(extras);
        } else if (METHOD_GET_BINDER.equals(method)) {
            if (!handleGetBinder(reply)) {
                return null;
            }
        }
        return reply;
    }

    private void handleSendBinder(Bundle extras) {
        if (ShizukuBridge.isBinderAlive()) {
            return;
        }
        try {
            BinderContainer container = extras.getParcelable(EXTRA_BINDER);
            if (container != null && container.binder != null) {
                Context ctx = getContext();
                String pkg = ctx != null ? ctx.getPackageName() : "io.github.deepseekbridge";
                Log.i(TAG, "Shizuku binder received for " + pkg);
                ShizukuBridge.onBinderReceived(container.binder, pkg);
            }
        } catch (Throwable tr) {
            Log.w(TAG, "handleSendBinder failed", tr);
        }
    }

    private boolean handleGetBinder(Bundle reply) {
        IBinder binder = ShizukuBridge.getBinder();
        if (binder == null || !binder.pingBinder()) {
            return false;
        }
        reply.putParcelable(EXTRA_BINDER, new BinderContainer(binder));
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        return null;
    }

    @Override
    public String getType(Uri uri) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
