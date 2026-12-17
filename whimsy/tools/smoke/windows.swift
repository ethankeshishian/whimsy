// Prints the on-screen windows of one process as JSON lines, so smoke
// captures can use `screencapture -l <id>` instead of a screen region.
import CoreGraphics
import Foundation

let pid = Int32(CommandLine.arguments[1])!
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
for w in list where (w[kCGWindowOwnerPID as String] as? Int32) == pid {
  guard let id = w[kCGWindowNumber as String] as? Int,
        let b = w[kCGWindowBounds as String] as? [String: Double] else { continue }
  let rect = [b["X"] ?? 0, b["Y"] ?? 0, b["Width"] ?? 0, b["Height"] ?? 0]
  let data = try! JSONSerialization.data(withJSONObject: ["id": id, "rect": rect])
  print(String(data: data, encoding: .utf8)!)
}
