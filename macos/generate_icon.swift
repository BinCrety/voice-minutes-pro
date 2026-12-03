import Cocoa
import ImageIO
import UniformTypeIdentifiers

func renderIcon(size: Int) -> NSImage {
    let img = NSImage(size: NSSize(width: size, height: size))
    img.lockFocus()
    guard let ctx = NSGraphicsContext.current?.cgContext else {
        img.unlockFocus()
        return img
    }

    let s = CGFloat(size)
    let pad = s * 0.08
    let rect = CGRect(x: pad, y: pad, width: s - pad * 2, height: s - pad * 2)
    let corner = rect.width * 0.225

    // 1. 圆角矩形底座渐变 (深空靛蓝 -> 紫罗兰 Obsidian 质感)
    let path = CGPath(roundedRect: rect, cornerWidth: corner, cornerHeight: corner, transform: nil)
    ctx.saveGState()
    ctx.addPath(path)
    ctx.clip()

    let colorSpace = CGColorSpaceCreateDeviceRGB()
    let bgColors = [
        CGColor(red: 0.08, green: 0.09, blue: 0.24, alpha: 1.0),
        CGColor(red: 0.22, green: 0.12, blue: 0.48, alpha: 1.0),
        CGColor(red: 0.04, green: 0.06, blue: 0.16, alpha: 1.0)
    ] as CFArray
    let locations: [CGFloat] = [0.0, 0.55, 1.0]
    if let grad = CGGradient(colorsSpace: colorSpace, colors: bgColors, locations: locations) {
        ctx.drawLinearGradient(
            grad,
            start: CGPoint(x: rect.minX, y: rect.maxY),
            end: CGPoint(x: rect.maxX, y: rect.minY),
            options: []
        )
    }

    // 顶部高光光晕
    let glowColors = [
        CGColor(red: 0.38, green: 0.45, blue: 0.98, alpha: 0.35),
        CGColor(red: 0.38, green: 0.45, blue: 0.98, alpha: 0.0)
    ] as CFArray
    if let radial = CGGradient(colorsSpace: colorSpace, colors: glowColors, locations: [0.0, 1.0]) {
        ctx.drawRadialGradient(
            radial,
            startCenter: CGPoint(x: s * 0.35, y: s * 0.72),
            startRadius: 0,
            endCenter: CGPoint(x: s * 0.35, y: s * 0.72),
            endRadius: s * 0.45,
            options: []
        )
    }
    ctx.restoreGState()

    // 2. 边框微光
    ctx.saveGState()
    ctx.addPath(path)
    ctx.setStrokeColor(CGColor(red: 0.55, green: 0.48, blue: 0.95, alpha: 0.55))
    ctx.setLineWidth(max(1.0, s * 0.015))
    ctx.strokePath()
    ctx.restoreGState()

    // 3. 声波律动柱 (左右对称翡翠绿/青色音轨波形)
    let waveBars: [(xOffset: CGFloat, heightRatio: CGFloat)] = [
        (-0.28, 0.16),
        (-0.21, 0.28),
        (-0.14, 0.19),
        (0.14, 0.22),
        (0.21, 0.30),
        (0.28, 0.15)
    ]
    let barWidth = max(2.0, s * 0.036)
    for bar in waveBars {
        let bx = s * 0.5 + s * bar.xOffset - barWidth / 2
        let bh = s * bar.heightRatio
        let by = s * 0.52 - bh / 2
        let barRect = CGRect(x: bx, y: by, width: barWidth, height: bh)
        let barPath = CGPath(roundedRect: barRect, cornerWidth: barWidth / 2, cornerHeight: barWidth / 2, transform: nil)
        ctx.addPath(barPath)
        ctx.setFillColor(CGColor(red: 0.20, green: 0.85, blue: 0.65, alpha: 0.92))
        ctx.fillPath()
    }

    // 4. 中心录音麦克风胶囊主体 (纯白高对比度)
    let micWidth = s * 0.16
    let micHeight = s * 0.27
    let micRect = CGRect(x: (s - micWidth) / 2, y: s * 0.43, width: micWidth, height: micHeight)
    let micPath = CGPath(roundedRect: micRect, cornerWidth: micWidth / 2, cornerHeight: micWidth / 2, transform: nil)
    ctx.addPath(micPath)
    ctx.setFillColor(CGColor(red: 0.98, green: 0.99, blue: 1.0, alpha: 1.0))
    ctx.fillPath()

    // 麦克风 U 型托架与底座
    let arcRadius = s * 0.135
    let arcCenter = CGPoint(x: s * 0.5, y: s * 0.51)
    ctx.setStrokeColor(CGColor(red: 0.95, green: 0.97, blue: 1.0, alpha: 0.95))
    ctx.setLineWidth(max(1.5, s * 0.035))
    ctx.setLineCap(.round)
    ctx.addArc(center: arcCenter, radius: arcRadius, startAngle: .pi, endAngle: 0, clockwise: false)
    ctx.strokePath()

    // 竖杆与横底座
    ctx.move(to: CGPoint(x: s * 0.5, y: arcCenter.y - arcRadius))
    ctx.addLine(to: CGPoint(x: s * 0.5, y: s * 0.27))
    ctx.move(to: CGPoint(x: s * 0.39, y: s * 0.27))
    ctx.addLine(to: CGPoint(x: s * 0.61, y: s * 0.27))
    ctx.strokePath()

    // 5. 右下角 Obsidian 紫晶目标对勾徽章
    let badgeR = s * 0.12
    let badgeCenter = CGPoint(x: s * 0.73, y: s * 0.27)
    ctx.setFillColor(CGColor(red: 0.55, green: 0.36, blue: 0.96, alpha: 1.0))
    ctx.fillEllipse(in: CGRect(x: badgeCenter.x - badgeR, y: badgeCenter.y - badgeR, width: badgeR * 2, height: badgeR * 2))

    ctx.setStrokeColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.setLineWidth(max(1.5, s * 0.028))
    ctx.move(to: CGPoint(x: badgeCenter.x - badgeR * 0.45, y: badgeCenter.y - badgeR * 0.05))
    ctx.addLine(to: CGPoint(x: badgeCenter.x - badgeR * 0.1, y: badgeCenter.y - badgeR * 0.4))
    ctx.addLine(to: CGPoint(x: badgeCenter.x + badgeR * 0.5, y: badgeCenter.y + badgeR * 0.35))
    ctx.strokePath()

    img.unlockFocus()
    return img
}

func savePNG(_ image: NSImage, to path: String, pixelSize: Int) {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: pixelSize,
        pixelsHigh: pixelSize,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    image.draw(in: NSRect(x: 0, y: 0, width: pixelSize, height: pixelSize))
    NSGraphicsContext.restoreGraphicsState()
    let data = rep.representation(using: .png, properties: [:])!
    try! data.write(to: URL(fileURLWithPath: path))
}

func saveICNS(to icnsPath: String, pngPreviewPath: String) {
    let sizes = [16, 32, 64, 128, 256, 512, 1024]
    let url = URL(fileURLWithPath: icnsPath) as CFURL
    guard let dest = CGImageDestinationCreateWithURL(url, "com.apple.icns" as CFString, sizes.count, nil) else {
        fatalError("Failed to create CGImageDestination for icns")
    }
    for sz in sizes {
        let img = renderIcon(size: sz)
        let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: sz,
            pixelsHigh: sz,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        )!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        img.draw(in: NSRect(x: 0, y: 0, width: sz, height: sz))
        NSGraphicsContext.restoreGraphicsState()
        if let cgImg = rep.cgImage {
            CGImageDestinationAddImage(dest, cgImg, nil)
        }
        if sz == 512 {
            let pngData = rep.representation(using: .png, properties: [:])!
            try? pngData.write(to: URL(fileURLWithPath: pngPreviewPath))
        }
    }
    CGImageDestinationFinalize(dest)
}

let outputIcnsPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "/tmp/AppIcon.icns"
let outputPngPath = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "/tmp/AppIcon.png"
saveICNS(to: outputIcnsPath, pngPreviewPath: outputPngPath)
print("Generated native AppIcon.icns at \(outputIcnsPath)")
