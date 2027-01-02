import AVFoundation
import Capacitor
import ImageIO
import Photos
import PhotosUI
import UIKit
import UniformTypeIdentifiers

// 김실장 아이폰·아이패드 앱 사진 고르기.
// 사진이 바로 펼쳐지고, 고른 순서가 번호로 보이고, 아래 버튼에 고른 장수가 나온다. 카메라도 여기서 연다.
// 애플의 사진 선택 화면(PHPicker)을 안에 넣은 것이라 앨범 전체를 보는 권한을 묻지 않고, 고른 사진만 앱에 들어온다.
// 웹에서: Capacitor.Plugins.KimsiljangPhotos.pick({ limit, title }) → { photos: [JPEG base64, ...], failed: 못 읽은 장수 }
// iOS 16 이하는 { unsupported: true } 를 돌려주고, 웹이 예전 방식(사진 찍기/앨범)으로 연다.
@objc(KimsiljangPhotosPlugin)
public class KimsiljangPhotosPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KimsiljangPhotosPlugin"
    public let jsName = "KimsiljangPhotos"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise)
    ]

    @objc func pick(_ call: CAPPluginCall) {
        let limit = max(1, call.getInt("limit") ?? 1)
        let title = call.getString("title") ?? "사진 가져오기"
        DispatchQueue.main.async {
            guard #available(iOS 17.0, *) else { call.resolve(["unsupported": true]); return }
            guard let host = self.bridge?.viewController, host.presentedViewController == nil else {
                call.reject("busy"); return
            }
            let sheet = PhotoPickSheet(limit: limit, title: title) { photos, failed in
                call.resolve(["photos": photos.map { $0.base64EncodedString() }, "failed": failed])
            }
            host.present(sheet, animated: true)
        }
    }
}

// 불러온 사진을 고른 순서대로 모아 둔다 (메인 스레드에서만 만진다)
private final class LoadedPhotos: @unchecked Sendable {
    var photos: [Data?]
    var left: Int
    init(count: Int) { photos = [Data?](repeating: nil, count: count); left = count }
}

// 큰 사진을 통째로 펼치지 않고 긴 쪽 2000 픽셀로 바로 줄인다(메뉴판 인식에 쓰는 크기).
// 찍은 방향을 바로 세우고, 새 JPEG 로 만들어서 사진 속 위치 정보는 빠진다.
private func shrinkPhoto(_ data: Data) -> Data? {
    guard let src = CGImageSourceCreateWithData(data as CFData, nil),
          let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, [
              kCGImageSourceCreateThumbnailFromImageAlways: true,
              kCGImageSourceCreateThumbnailWithTransform: true,
              kCGImageSourceThumbnailMaxPixelSize: 2000
          ] as CFDictionary) else { return nil }
    return UIImage(cgImage: cg).jpegData(compressionQuality: 0.88)
}

@available(iOS 17.0, *)
final class PhotoPickSheet: UIViewController, PHPickerViewControllerDelegate, UIImagePickerControllerDelegate,
    UINavigationControllerDelegate, UIAdaptivePresentationControllerDelegate {
    private static let blue = UIColor(red: 0x3B / 255, green: 0x5F / 255, blue: 0xFF / 255, alpha: 1)

    private let limit: Int
    private var onDone: (([Data], Int) -> Void)?
    private var selected: [PHPickerResult] = []
    private let addButton = UIButton(type: .system)
    private let cameraButton = UIButton(type: .system)
    private let closeButton = UIButton(type: .system)
    private let titleLabel = UILabel()

    init(limit: Int, title: String, onDone: @escaping ([Data], Int) -> Void) {
        self.limit = limit
        self.onDone = onDone
        super.init(nibName: nil, bundle: nil)
        self.title = title
        modalPresentationStyle = .pageSheet
        overrideUserInterfaceStyle = .light
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        presentationController?.delegate = self

        // 위: 닫기 · 제목 · 카메라
        titleLabel.font = .systemFont(ofSize: 17, weight: .bold)
        titleLabel.textAlignment = .center
        titleLabel.adjustsFontSizeToFitWidth = true
        titleLabel.minimumScaleFactor = 0.8
        setUpIcon(closeButton, symbol: "xmark", label: "닫기", action: #selector(cancel))
        setUpIcon(cameraButton, symbol: "camera.fill", label: "사진 찍기", action: #selector(openCamera))
        cameraButton.isHidden = !UIImagePickerController.isSourceTypeAvailable(.camera)
        let header = UIStackView(arrangedSubviews: [closeButton, titleLabel, cameraButton])
        header.alignment = .center
        header.spacing = 8

        // 가운데: 사진
        // photoLibrary 를 넘기면 고른 사진마다 이름표(assetIdentifier)가 와서 넘친 사진을 되돌릴 수 있다. 권한 창은 뜨지 않는다
        var config = PHPickerConfiguration(photoLibrary: .shared())
        config.filter = .images
        // 여기에 장수를 넣으면 아이폰이 "최대 5장의 사진을 선택합니다" 를 또 띄운다. 여러 장은 아래 didFinishPicking 에서 직접 센다
        config.selectionLimit = limit == 1 ? 1 : 0
        config.selection = limit == 1 ? .continuous : .continuousAndOrdered // 한 장이면 체크, 여러 장이면 순서 번호
        config.preferredAssetRepresentationMode = .compatible
        config.disabledCapabilities = [.selectionActions, .stagingArea] // 추가·취소는 우리 버튼으로, 고른 사진만 다시 보는 단계는 없앤다
        // 고를 때부터 위치를 뺀다 (안 쓰는 정보이고, "위치가 포함됨" 안내가 사장님을 놀라게 한다).
        // iOS 27 에 생긴 설정이라 Xcode 27(Swift 6.4) 이상에서만 들어간다. 그 아래도 shrinkPhoto 에서 위치가 빠진다
        #if compiler(>=6.4)
        if #available(iOS 27.0, *) { config.metadataOptions = [.removeLocation] }
        #endif
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = self
        addChild(picker)

        // 아래: 사진 N장 추가
        addButton.addTarget(self, action: #selector(add), for: .touchUpInside)

        for v in [header, picker.view!, addButton] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(v)
        }
        picker.didMove(toParent: self)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            header.topAnchor.constraint(equalTo: safe.topAnchor, constant: 12),
            header.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 12),
            header.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -12),
            header.heightAnchor.constraint(equalToConstant: 44),
            picker.view.topAnchor.constraint(equalTo: header.bottomAnchor, constant: 8),
            picker.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            picker.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            picker.view.bottomAnchor.constraint(equalTo: addButton.topAnchor, constant: -10),
            addButton.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16),
            addButton.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            addButton.heightAnchor.constraint(equalToConstant: 54),
            addButton.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -10)
        ])
        refresh()
    }

    private func setUpIcon(_ b: UIButton, symbol: String, label: String, action: Selector) {
        var c = UIButton.Configuration.gray()
        c.image = UIImage(systemName: symbol)
        c.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 15, weight: .semibold)
        c.cornerStyle = .capsule
        c.baseForegroundColor = .label
        b.configuration = c
        b.accessibilityLabel = label
        b.addTarget(self, action: action, for: .touchUpInside)
        b.widthAnchor.constraint(equalToConstant: 44).isActive = true
        b.heightAnchor.constraint(equalToConstant: 44).isActive = true
    }

    private func refresh(loading: Bool = false) {
        var c = UIButton.Configuration.filled()
        c.baseBackgroundColor = Self.blue
        c.baseForegroundColor = .white
        c.cornerStyle = .large
        c.showsActivityIndicator = loading
        c.imagePadding = 8
        var text = AttributedString(loading ? "사진을 가져오고 있어요" : selected.isEmpty ? "사진을 골라 주세요" : "사진 \(selected.count)장 추가")
        text.font = .systemFont(ofSize: 17, weight: .bold)
        c.attributedTitle = text
        addButton.configuration = c
        // 꽉 차면 더 고를 수 없으니 이유를 제목 자리에 알려 준다
        let full = limit > 1 && selected.count >= limit
        titleLabel.text = full ? "최대 \(limit)장까지 골랐어요" : limit > 1 ? "\(title ?? "") (최대 \(limit)장)" : title
        titleLabel.textColor = full ? Self.blue : .label
        addButton.isEnabled = !loading && !selected.isEmpty
        closeButton.isEnabled = !loading
        // 여러 장일 때 꽉 찼으면 더 찍을 수 없다. 한 장짜리는 찍은 사진이 고른 사진을 대신한다
        cameraButton.isEnabled = !loading && (limit == 1 || selected.count < limit)
        isModalInPresentation = loading
    }

    // 고를 때마다 불린다. results 는 고른 순서대로 들어 있다
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        let over = results.dropFirst(limit)
        selected = Array(results.prefix(limit))
        refresh()
        guard !over.isEmpty else { return }
        // 최대 장수를 넘겨 고르면 방금 고른 것만 되돌리고 알려 준다
        picker.deselectAssets(withIdentifiers: over.compactMap { $0.assetIdentifier })
        titleLabel.text = "최대 \(limit)장까지 고를 수 있어요"
        UINotificationFeedbackGenerator().notificationOccurred(.warning)
    }

    @objc private func cancel() { finish([], 0) }
    @objc private func add() { load(selected, extra: nil) }

    // 아래로 쓸어내려 닫았을 때
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        onDone?([], 0)
        onDone = nil
    }

    private func finish(_ photos: [Data], _ failed: Int) {
        guard let done = onDone else { return }
        onDone = nil
        dismiss(animated: true) { done(photos, failed) }
    }

    private func load(_ items: [PHPickerResult], extra: Data?) {
        refresh(loading: true)
        view.isUserInteractionEnabled = false
        guard !items.isEmpty else { finish(extra.map { [$0] } ?? [], 0); return }
        let box = LoadedPhotos(count: items.count)
        for (i, item) in items.enumerated() {
            item.itemProvider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
                let jpeg = data.flatMap { shrinkPhoto($0) }
                DispatchQueue.main.async {
                    box.photos[i] = jpeg
                    box.left -= 1
                    guard box.left == 0 else { return }
                    let ok = box.photos.compactMap { $0 } // 고른 순서 그대로
                    self.finish(ok + (extra.map { [$0] } ?? []), box.photos.count - ok.count)
                }
            }
        }
    }

    // ── 카메라 ──
    @objc private func openCamera() {
        AVCaptureDevice.requestAccess(for: .video) { ok in
            DispatchQueue.main.async { ok ? self.showCamera() : self.showCameraDenied() }
        }
    }

    private func showCamera() {
        let cam = UIImagePickerController()
        cam.sourceType = .camera
        cam.delegate = self
        cam.modalPresentationStyle = .fullScreen
        present(cam, animated: true)
    }

    private func showCameraDenied() {
        let a = UIAlertController(title: "카메라를 쓸 수 없어요", message: "설정에서 카메라를 허용하면 바로 찍을 수 있어요.", preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "닫기", style: .cancel))
        a.addAction(UIAlertAction(title: "설정 열기", style: .default) { _ in
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
        })
        present(a, animated: true)
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { picker.dismiss(animated: true) }

    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        let shot = (info[.originalImage] as? UIImage).flatMap { $0.jpegData(compressionQuality: 0.95) }.flatMap { shrinkPhoto($0) }
        picker.dismiss(animated: true) {
            guard let shot = shot else { return }
            self.load(self.limit == 1 ? [] : self.selected, extra: shot)
        }
    }
}
