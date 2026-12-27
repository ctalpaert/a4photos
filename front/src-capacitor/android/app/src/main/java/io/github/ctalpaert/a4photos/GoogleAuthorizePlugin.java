package io.github.ctalpaert.a4photos;

import android.app.Activity;
import android.app.PendingIntent;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.ArrayList;
import java.util.List;

/**
 * Obtains a Google OAuth access token for arbitrary scopes through
 * Google Identity Services' AuthorizationClient. No sign-in, no backend:
 * the token is authorized for this app by its package name and signing
 * certificate (Android OAuth client in the Google Cloud project).
 */
@CapacitorPlugin(name = "GoogleAuthorize")
public class GoogleAuthorizePlugin extends Plugin {

    private ActivityResultLauncher<IntentSenderRequest> consentLauncher;
    private PluginCall pendingCall;

    @Override
    public void load() {
        consentLauncher = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            this::onConsentResult
        );
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        JSArray scopesArg = call.getArray("scopes");
        if (scopesArg == null || scopesArg.length() == 0) {
            call.reject("scopes is required", "INVALID_ARGUMENT");
            return;
        }
        final boolean interactive = call.getBoolean("interactive", true);
        List<Scope> scopes = new ArrayList<>();
        try {
            for (Object s : scopesArg.toList()) {
                scopes.add(new Scope(String.valueOf(s)));
            }
        } catch (Exception e) {
            call.reject("invalid scopes", "INVALID_ARGUMENT", e);
            return;
        }
        AuthorizationRequest request = AuthorizationRequest.builder().setRequestedScopes(scopes).build();
        Identity.getAuthorizationClient(getActivity())
            .authorize(request)
            .addOnSuccessListener(result -> {
                if (!result.hasResolution()) {
                    resolveWith(call, result); // already granted: no UI
                    return;
                }
                if (!interactive) {
                    call.reject("User interaction required", "INTERACTION_REQUIRED");
                    return;
                }
                PendingIntent pendingIntent = result.getPendingIntent();
                if (pendingIntent == null) {
                    call.reject("Authorization resolution has no pending intent", "AUTHORIZE_FAILED");
                    return;
                }
                if (pendingCall != null) {
                    call.reject("Another authorization is in progress", "BUSY");
                    return;
                }
                pendingCall = call;
                consentLauncher.launch(new IntentSenderRequest.Builder(pendingIntent).build());
            })
            .addOnFailureListener(e -> call.reject(e.getMessage(), failureCode(e), e));
    }

    /** Tells the web side a failure of the network, which the user can do something about, from the others. */
    private static String failureCode(Exception e) {
        boolean offline = e instanceof ApiException && ((ApiException) e).getStatusCode() == CommonStatusCodes.NETWORK_ERROR;
        return offline ? "NETWORK_ERROR" : "AUTHORIZE_FAILED";
    }

    private void onConsentResult(ActivityResult activityResult) {
        PluginCall call = pendingCall;
        pendingCall = null;
        if (call == null) {
            return;
        }
        int resultCode = activityResult.getResultCode();
        if (activityResult.getData() == null) {
            call.reject("Authorization canceled (resultCode " + resultCode + ", no data)", "CANCELED");
            return;
        }
        // Play services carries the real status (e.g. 10 = wrong package or SHA-1 in the
        // OAuth client) in the intent, whatever the result code: always ask it.
        try {
            AuthorizationResult result = Identity.getAuthorizationClient(getActivity())
                .getAuthorizationResultFromIntent(activityResult.getData());
            resolveWith(call, result);
        } catch (ApiException e) {
            boolean canceled = e.getStatusCode() == CommonStatusCodes.CANCELED;
            call.reject(
                "status " + e.getStatusCode() + ", resultCode " + resultCode + ": " + e.getMessage(),
                canceled ? "CANCELED" : failureCode(e),
                e
            );
        } catch (Exception e) {
            call.reject(String.valueOf(e), "AUTHORIZE_FAILED", e);
        }
    }

    @PluginMethod
    public void clearToken(PluginCall call) {
        String token = call.getString("token");
        if (token == null) {
            call.reject("token is required", "INVALID_ARGUMENT");
            return;
        }
        Identity.getAuthorizationClient(getActivity())
            .clearToken(ClearTokenRequest.builder().setToken(token).build())
            .addOnSuccessListener(unused -> call.resolve())
            .addOnFailureListener(e -> call.reject(e.getMessage(), "CLEAR_TOKEN_FAILED", e));
    }

    private void resolveWith(PluginCall call, AuthorizationResult result) {
        String accessToken = result.getAccessToken();
        if (accessToken == null) {
            call.reject("No access token returned", "NO_ACCESS_TOKEN");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("accessToken", accessToken);
        ret.put("grantedScopes", new JSArray(result.getGrantedScopes()));
        call.resolve(ret);
    }
}
