import Cocoa
import ImageIO
import UniformTypeIdentifiers

func drawObsidianGradient(in ctx: CGContext, colorSpace: CGColorSpace, topY: CGFloat, bottomY: CGFloat, centerX: CGFloat) {
    let obsidianColors = [
        CGColor(red: 0.043, green: 0.047, blue: 0.059, alpha: 1.0), // #0B0C0F
        CGColor(red: 0.118, green: 0.125, blue: 0.149, alpha: 1.0), // #1E2026
        CGColor(red: 0.259, green: 0.275, blue: 0.310, alpha: 1.0)  // #42464F
    ] as CFArray
    if let grad = CGGradient(colorsSpace: colorSpace, colors: obsidianColors, locations: [0.0, 0.54, 1.0]) {
        ctx.drawLinearGradient(
            grad,
            start: CGPoint(x: centerX, y: topY),
            end: CGPoint(x: centerX, y: bottomY),
            options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
        )
    }
}

func renderIcon(size: Int) -> NSImage {
    let img = NSImage(size: NSSize(width: size, height: size))
    img.lockFocus()
    guard let ctx = NSGraphicsContext.current?.cgContext else {
        img.unlockFocus()
        return img
    }

    let s = CGFloat(size)
    let pad = s * 0.095
    let rect = CGRect(x: pad, y: pad, width: s - pad * 2, height: s - pad * 2)
    let corner = rect.width * 0.228
    let tilePath = CGPath(roundedRect: rect, cornerWidth: corner, cornerHeight: corner, transform: nil)
    let colorSpace = CGColorSpaceCreateDeviceRGB()

    // 1. 纯白 macOS 圆角底座 + 柔和环境阴影
    ctx.saveGState()
    ctx.setShadow(
        offset: CGSize(width: 0, height: -s * 0.016),
        blur: s * 0.028,
        color: CGColor(red: 0, green: 0, blue: 0, alpha: 0.14)
    )
    ctx.addPath(tilePath)
    ctx.setFillColor(CGColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0))
    ctx.fillPath()
    ctx.restoreGState()

    ctx.saveGState()
    ctx.addPath(tilePath)
    ctx.clip()
    let tileColors = [
        CGColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0),
        CGColor(red: 0.965, green: 0.969, blue: 0.980, alpha: 1.0)
    ] as CFArray
    if let bgGrad = CGGradient(colorsSpace: colorSpace, colors: tileColors, locations: [0.0, 1.0]) {
        ctx.drawLinearGradient(
            bgGrad,
            start: CGPoint(x: rect.midX, y: rect.maxY),
            end: CGPoint(x: rect.midX, y: rect.minY),
            options: []
        )
    }
    ctx.restoreGState()

    ctx.saveGState()
    ctx.addPath(tilePath)
    ctx.setStrokeColor(CGColor(red: 0.0, green: 0.0, blue: 0.0, alpha: 0.055))
    ctx.setLineWidth(max(0.75, s * 0.004))
    ctx.strokePath()
    ctx.restoreGState()

    // 2. 两侧对称流光声波弧线（借鉴参考图一的柔和多色渐变光晕）
    let waveCenter = CGPoint(x: s * 0.50, y: s * 0.635)
    let wavePath = CGMutablePath()
    let innerSpan = CGFloat.pi * (19.0 / 180.0)
    let outerSpan = CGFloat.pi * (25.0 / 180.0)
    let innerR = s * 0.205
    let outerR = s * 0.275

    // 右侧两道声波弧
    wavePath.move(to: CGPoint(x: waveCenter.x + innerR * cos(-innerSpan), y: waveCenter.y + innerR * sin(-innerSpan)))
    wavePath.addArc(center: waveCenter, radius: innerR, startAngle: -innerSpan, endAngle: innerSpan, clockwise: false)

    wavePath.move(to: CGPoint(x: waveCenter.x + outerR * cos(-outerSpan), y: waveCenter.y + outerR * sin(-outerSpan)))
    wavePath.addArc(center: waveCenter, radius: outerR, startAngle: -outerSpan, endAngle: outerSpan, clockwise: false)

    // 左侧两道声波弧
    wavePath.move(to: CGPoint(x: waveCenter.x + innerR * cos(.pi - innerSpan), y: waveCenter.y + innerR * sin(.pi - innerSpan)))
    wavePath.addArc(center: waveCenter, radius: innerR, startAngle: .pi - innerSpan, endAngle: .pi + innerSpan, clockwise: false)

    wavePath.move(to: CGPoint(x: waveCenter.x + outerR * cos(.pi - outerSpan), y: waveCenter.y + outerR * sin(.pi - outerSpan)))
    wavePath.addArc(center: waveCenter, radius: outerR, startAngle: .pi - outerSpan, endAngle: .pi + outerSpan, clockwise: false)

    let waveStroked = wavePath.copy(
        strokingWithWidth: max(1.5, s * 0.036),
        lineCap: .round,
        lineJoin: .round,
        miterLimit: 4
    )

    ctx.saveGState()
    ctx.setShadow(
        offset: CGSize(width: 0, height: -s * 0.012),
        blur: s * 0.024,
        color: CGColor(red: 0.231, green: 0.510, blue: 0.965, alpha: 0.20)
    )
    ctx.beginTransparencyLayer(auxiliaryInfo: nil)
    ctx.addPath(waveStroked)
    ctx.clip()
    let pulseColors = [
        CGColor(red: 0.976, green: 0.451, blue: 0.086, alpha: 1.0), // #F97316
        CGColor(red: 0.961, green: 0.718, blue: 0.192, alpha: 1.0), // #F5B731
        CGColor(red: 0.180, green: 0.769, blue: 0.545, alpha: 1.0), // #2EC48B
        CGColor(red: 0.231, green: 0.510, blue: 0.965, alpha: 1.0)  // #3B82F6
    ] as CFArray
    if let pulseGrad = CGGradient(colorsSpace: colorSpace, colors: pulseColors, locations: [0.0, 0.30, 0.65, 1.0]) {
        ctx.drawLinearGradient(
            pulseGrad,
            start: CGPoint(x: s * 0.50, y: waveCenter.y + outerR * sin(outerSpan)),
            end: CGPoint(x: s * 0.50, y: waveCenter.y - outerR * sin(outerSpan)),
            options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
        )
    }
    ctx.endTransparencyLayer()
    ctx.restoreGState()

    // 3. 中央雕塑感曜石黑录音麦克风（借鉴参考图二的哑光黑灰质感与极简几何）
    // 3a. 麦克风胶囊本体
    let micWidth = s * 0.195
    let micHeight = s * 0.305
    let micRect = CGRect(x: (s - micWidth) / 2, y: s * 0.445, width: micWidth, height: micHeight)
    let micPath = CGPath(roundedRect: micRect, cornerWidth: micWidth / 2, cornerHeight: micWidth / 2, transform: nil)

    ctx.saveGState()
    ctx.setShadow(
        offset: CGSize(width: 0, height: -s * 0.014),
        blur: s * 0.024,
        color: CGColor(red: 0.0, green: 0.0, blue: 0.0, alpha: 0.16)
    )
    ctx.beginTransparencyLayer(auxiliaryInfo: nil)
    ctx.addPath(micPath)
    ctx.clip()
    drawObsidianGradient(in: ctx, colorSpace: colorSpace, topY: micRect.maxY, bottomY: micRect.minY, centerX: s * 0.50)
    ctx.endTransparencyLayer()
    ctx.restoreGState()

    // 3b. U 型托架与底座支架
    let cradlePath = CGMutablePath()
    let cradleCenter = CGPoint(x: s * 0.50, y: s * 0.540)
    let cradleR = s * 0.155
    cradlePath.move(to: CGPoint(x: cradleCenter.x - cradleR, y: cradleCenter.y))
    cradlePath.addArc(center: cradleCenter, radius: cradleR, startAngle: .pi, endAngle: 0, clockwise: false)

    let stemTopY = cradleCenter.y - cradleR
    let baseY = s * 0.285
    cradlePath.move(to: CGPoint(x: s * 0.50, y: stemTopY))
    cradlePath.addLine(to: CGPoint(x: s * 0.50, y: baseY))
    cradlePath.move(to: CGPoint(x: s * 0.405, y: baseY))
    cradlePath.addLine(to: CGPoint(x: s * 0.595, y: baseY))

    let cradleStroked = cradlePath.copy(
        strokingWithWidth: max(1.6, s * 0.042),
        lineCap: .round,
        lineJoin: .round,
        miterLimit: 4
    )

    ctx.saveGState()
    ctx.setShadow(
        offset: CGSize(width: 0, height: -s * 0.012),
        blur: s * 0.020,
        color: CGColor(red: 0.0, green: 0.0, blue: 0.0, alpha: 0.14)
    )
    ctx.beginTransparencyLayer(auxiliaryInfo: nil)
    ctx.addPath(cradleStroked)
    ctx.clip()
    drawObsidianGradient(in: ctx, colorSpace: colorSpace, topY: cradleCenter.y, bottomY: baseY - s * 0.025, centerX: s * 0.50)
    ctx.endTransparencyLayer()
    ctx.restoreGState()

    img.unlockFocus()
    return img
}

func renderBitmapRep(size: Int) -> NSBitmapImageRep {
    let img = renderIcon(size: size)
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: size,
        pixelsHigh: size,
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
    img.draw(in: NSRect(x: 0, y: 0, width: size, height: size))
    NSGraphicsContext.restoreGraphicsState()
    return rep
}

func saveICNS(to icnsPath: String, pngPreviewPath: String, iconsetDir: String?) {
    let sizes = [16, 32, 64, 128, 256, 512, 1024]
    let url = URL(fileURLWithPath: icnsPath) as CFURL
    guard let dest = CGImageDestinationCreateWithURL(url, "com.apple.icns" as CFString, sizes.count, nil) else {
        fatalError("Failed to create CGImageDestination for icns")
    }

    var repsBySize: [Int: NSBitmapImageRep] = [:]
    for sz in sizes {
        let rep = renderBitmapRep(size: sz)
        repsBySize[sz] = rep
        if let cgImg = rep.cgImage {
            CGImageDestinationAddImage(dest, cgImg, nil)
        }
        if sz == 512, let pngData = rep.representation(using: .png, properties: [:]) {
            try? pngData.write(to: URL(fileURLWithPath: pngPreviewPath))
        }
    }
    CGImageDestinationFinalize(dest)

    if let dir = iconsetDir, !dir.isEmpty {
        try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
        let iconsetMapping: [(name: String, size: Int)] = [
            ("icon_16x16.png", 16),
            ("icon_16x16@2x.png", 32),
            ("icon_32x32.png", 32),
            ("icon_32x32@2x.png", 64),
            ("icon_128x128.png", 128),
            ("icon_128x128@2x.png", 256),
            ("icon_256x256.png", 256),
            ("icon_256x256@2x.png", 512),
            ("icon_512x512.png", 512),
            ("icon_512x512@2x.png", 1024)
        ]
        for entry in iconsetMapping {
            if let rep = repsBySize[entry.size],
               let pngData = rep.representation(using: .png, properties: [:]) {
                try? pngData.write(to: URL(fileURLWithPath: "\(dir)/\(entry.name)"))
            }
        }
    }
}

let outputIcnsPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "/tmp/AppIcon.icns"
let outputPngPath = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "/tmp/AppIcon.png"
let outputIconsetDir = CommandLine.arguments.count > 3 ? CommandLine.arguments[3] : nil
saveICNS(to: outputIcnsPath, pngPreviewPath: outputPngPath, iconsetDir: outputIconsetDir)
print("Generated native AppIcon.icns at \(outputIcnsPath)")
