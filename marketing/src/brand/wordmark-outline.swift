// One-off helper, NOT part of the build: prints the outline of the wordmark as SVG path data.
//
//   swift marketing/src/brand/wordmark-outline.swift "AccentForge"
//
// The app shows its name in the system rounded face (bold, tracking -0.025em). An SVG logo must
// not depend on an installed font, so the letters are converted to outlines once and pasted into
// marketing/brand/*.svg and marketing/src/af.js (WORDMARK). Re-run only if the name changes.
import AppKit
import CoreText

let text = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AccentForge"
let size: CGFloat = 100
let base = NSFont.systemFont(ofSize: size, weight: .bold)
guard let descriptor = base.fontDescriptor.withDesign(.rounded),
      let font = NSFont(descriptor: descriptor, size: size) else {
  fatalError("system rounded face not available")
}
let attributed = NSAttributedString(string: text, attributes: [
  .font: font,
  .kern: -0.025 * size,
])
let line = CTLineCreateWithAttributedString(attributed)
let path = CGMutablePath()
for run in CTLineGetGlyphRuns(line) as! [CTRun] {
  let attrs = CTRunGetAttributes(run) as NSDictionary
  let runFont = attrs[kCTFontAttributeName as String] as! CTFont
  let count = CTRunGetGlyphCount(run)
  var glyphs = [CGGlyph](repeating: 0, count: count)
  var positions = [CGPoint](repeating: .zero, count: count)
  CTRunGetGlyphs(run, CFRange(location: 0, length: count), &glyphs)
  CTRunGetPositions(run, CFRange(location: 0, length: count), &positions)
  for i in 0..<count {
    // Flip the y axis: fonts are y-up, SVG is y-down.
    var transform = CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: positions[i].x, ty: 0)
    if let glyph = CTFontCreatePathForGlyph(runFont, glyphs[i], &transform) {
      path.addPath(glyph)
    }
  }
}
func f(_ v: CGFloat) -> String {
  let s = String(format: "%.2f", Double(v))
  return s.hasSuffix(".00") ? String(s.dropLast(3)) : s
}
var d = ""
path.applyWithBlock { element in
  let p = element.pointee.points
  switch element.pointee.type {
  case .moveToPoint: d += "M\(f(p[0].x)) \(f(p[0].y))"
  case .addLineToPoint: d += "L\(f(p[0].x)) \(f(p[0].y))"
  case .addQuadCurveToPoint: d += "Q\(f(p[0].x)) \(f(p[0].y)) \(f(p[1].x)) \(f(p[1].y))"
  case .addCurveToPoint: d += "C\(f(p[0].x)) \(f(p[0].y)) \(f(p[1].x)) \(f(p[1].y)) \(f(p[2].x)) \(f(p[2].y))"
  case .closeSubpath: d += "Z"
  @unknown default: break
  }
}
let box = path.boundingBoxOfPath
print("font: \(font.fontName) size \(Int(size))")
print("bbox: x=\(f(box.minX)) y=\(f(box.minY)) w=\(f(box.width)) h=\(f(box.height))")
print("capHeight: \(f(font.capHeight)) xHeight: \(f(font.xHeight)) descender: \(f(font.descender))")
print("d: \(d)")
