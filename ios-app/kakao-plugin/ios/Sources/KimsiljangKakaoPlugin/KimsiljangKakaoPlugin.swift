import Capacitor
import Foundation
import KakaoSDKAuth
import KakaoSDKCommon
import KakaoSDKUser

// 김실장 아이폰 앱 카카오 로그인.
// 카카오톡이 깔려 있으면 카카오톡 앱으로, 없으면 카카오계정(웹) 로그인으로 받은 액세스 토큰을 돌려준다.
// 웹 화면은 이 토큰을 김실장 서버(/api/auth/kakao, POST)에 보내 Firebase 로그인 표로 바꾼다.
// 네이티브 앱 키는 capacitor.config.json 의 plugins.KimsiljangKakao.nativeAppKey (공개 키).
@objc(KimsiljangKakaoPlugin)
public class KimsiljangKakaoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KimsiljangKakaoPlugin"
    public let jsName = "KimsiljangKakao"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "login", returnType: CAPPluginReturnPromise)
    ]
    private var ready = false

    override public func load() {
        if let key = getConfig().getString("nativeAppKey"), !key.isEmpty {
            KakaoSDK.initSDK(appKey: key)
            ready = true
        }
        // 카카오톡에서 돌아온 주소(kakao{앱키}://oauth)를 카카오 SDK에 넘긴다. AppDelegate 를 고치지 않아도 되게.
        NotificationCenter.default.addObserver(self, selector: #selector(onOpenUrl(_:)), name: .capacitorOpenURL, object: nil)
    }

    @objc private func onOpenUrl(_ n: Notification) {
        guard let obj = n.object as? [String: Any], let url = obj["url"] as? URL else { return }
        if AuthApi.isKakaoTalkLoginUrl(url) {
            DispatchQueue.main.async { _ = AuthController.handleOpenUrl(url: url) }
        }
    }

    @objc func login(_ call: CAPPluginCall) {
        guard ready else { call.reject("not_configured"); return }
        DispatchQueue.main.async {
            let done: (OAuthToken?, Error?) -> Void = { token, error in
                if let error = error {
                    if let e = error as? SdkError, case .ClientFailed(let reason, _) = e, reason == .Cancelled {
                        call.reject("cancelled"); return
                    }
                    if let e = error as? SdkError, case .AuthFailed(let reason, _) = e, reason == .AccessDenied {
                        call.reject("cancelled"); return
                    }
                    call.reject("failed"); return
                }
                guard let token = token else { call.reject("failed"); return }
                call.resolve(["accessToken": token.accessToken])
            }
            if UserApi.isKakaoTalkLoginAvailable() {
                UserApi.shared.loginWithKakaoTalk(completion: done)
            } else {
                UserApi.shared.loginWithKakaoAccount(completion: done)
            }
        }
    }
}
