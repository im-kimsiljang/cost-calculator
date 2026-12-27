// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "KimsiljangKakao",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "KimsiljangKakao", targets: ["KimsiljangKakaoPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "9.0.0"),
        .package(url: "https://github.com/kakao/kakao-ios-sdk", .upToNextMajor(from: "2.23.0"))
    ],
    targets: [
        .target(
            name: "KimsiljangKakaoPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "KakaoSDKAuth", package: "kakao-ios-sdk"),
                .product(name: "KakaoSDKCommon", package: "kakao-ios-sdk"),
                .product(name: "KakaoSDKUser", package: "kakao-ios-sdk")
            ],
            path: "ios/Sources/KimsiljangKakaoPlugin")
    ]
)
