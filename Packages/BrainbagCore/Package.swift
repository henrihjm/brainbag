// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "BrainbagCore",
    platforms: [
        .iOS(.v17),
        .macOS(.v14),
    ],
    products: [
        .library(name: "BrainbagCore", targets: ["BrainbagCore"])
    ],
    targets: [
        .target(name: "BrainbagCore"),
        .testTarget(
            name: "BrainbagCoreTests",
            dependencies: ["BrainbagCore"],
            resources: [
                .copy("Fixtures"),
            ]
        ),
    ]
)
