const std = @import("std");
const canvas_cmd = @import("canvas_cmd.zig");

// When compiled natively, this program writes canvas commands to fd 3!
// Run it like:
//   zig build-exe test_canvas_native.zig
//   ./test_canvas_native 3>canvas_commands.bin
//   hexdump -C canvas_commands.bin | head -50
//
// Or pipe it directly to a viewer:
//   ./test_canvas_native 3>&1 >/dev/null | ./canvas_viewer
//
// This is the UNIX way - everything is a file!

pub fn main() !void {
    std.debug.print("Canvas Native Test - Writing to fd 3\n", .{});

    // Get a buffered canvas for ref 0
    const canvas = canvas_cmd.getBufferedCanvas(0);

    // Draw some test shapes
    std.debug.print("Drawing test pattern...\n", .{});

    // Clear the canvas
    try canvas.clearRect(0, 0, 800, 600);

    // Set fill style to red
    try canvas.setFillStyle(255, 0, 0, 1.0);

    // Draw a rectangle
    try canvas.fillRect(50, 50, 200, 100);

    // Set fill style to blue with transparency
    try canvas.setFillStyle(0, 0, 255, 0.5);

    // Draw another rectangle
    try canvas.fillRect(150, 100, 200, 100);

    // Create a gradient
    try canvas.createLinearGradient(0, 0, 400, 400);
    try canvas.addColorStop(0.0, 255, 0, 0, 1.0);
    try canvas.addColorStop(0.5, 0, 255, 0, 1.0);
    try canvas.addColorStop(1.0, 0, 0, 255, 1.0);
    try canvas.setFillGradient();

    // Draw with gradient
    try canvas.fillRect(300, 300, 150, 150);

    // Draw a path
    try canvas.beginPath();
    try canvas.moveTo(400, 50);
    try canvas.lineTo(500, 150);
    try canvas.lineTo(350, 150);
    try canvas.closePath();
    try canvas.fill();

    // Flush the commands to fd 3
    canvas_cmd.canvas_cmd_flush();

    std.debug.print("Done! Check fd 3 output\n", .{});

    // You can also write some stats
    const bytes_written = canvas_cmd.canvas_cmd_buffer_size();
    std.debug.print("Wrote approximately {} bytes of canvas commands\n", .{bytes_written});
}

// To analyze the output:
// 1. Run: ./test_canvas_native 3>output.bin
// 2. Use hexdump: hexdump -C output.bin
// 3. You'll see the actual canvas command structs!
//
// Each command starts with:
// - 1 byte opcode (see CanvasOp enum)
// - 4 bytes canvas_ref (little-endian i32)
// - Parameters based on opcode
//
// This is literally the same binary format that gets sent to the browser!
// The canvas is just a file descriptor!
