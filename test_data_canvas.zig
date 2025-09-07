const std = @import("std");
const canvas_cmd = @import("canvas_cmd.zig");
const canvas_buffer = @import("canvas_buffer.zig");

// Test program for the new data-oriented canvas buffer
// Run: ./test_data_canvas 3>data_canvas.bin
// Then: hexdump -C data_canvas.bin | head -50

pub fn main() !void {
    var gpa = std.heap.GeneralPurposeAllocator(.{}){};
    defer _ = gpa.deinit();
    const allocator = gpa.allocator();

    std.debug.print("Testing data-oriented canvas buffer...\n", .{});

    // Create a canvas buffer
    var buffer = canvas_buffer.CanvasBuffer.init(allocator);
    defer buffer.deinit();

    // Draw a simple scene
    std.debug.print("Building command buffer...\n", .{});

    // Clear background
    try buffer.setFillStyle(0, 0, 0, 0.05);
    try buffer.fillRect(0, 0, 800, 400);

    // Save state
    try buffer.add(.save);

    // Translate to center
    const center = try buffer.addPointF(400, 200);
    try buffer.add(.{ .translate = .{ .offset = center } });

    // Create gradient
    const grad_start = try buffer.addPointF(0, -100);
    const grad_end = try buffer.addPointF(0, 100);
    try buffer.add(.{ .create_linear_gradient = .{ .p1 = grad_start, .p2 = grad_end } });

    // Add gradient stops - note how we reuse RGB indices!
    const red = try buffer.addRgb(255, 0, 0);
    const green = try buffer.addRgb(0, 255, 0);
    const blue = try buffer.addRgb(0, 0, 255);

    try buffer.add(.{ .add_color_stop = .{ .position = @floatCast(0.0), .rgb = red } });
    try buffer.add(.{ .add_color_stop = .{ .position = @floatCast(0.5), .rgb = green } });
    try buffer.add(.{ .add_color_stop = .{ .position = @floatCast(1.0), .rgb = blue } });

    try buffer.add(.set_fill_gradient);

    // Draw a path with many points
    try buffer.add(.begin_path);

    // Generate a wave pattern
    const num_points = 100;
    var points: [num_points]u16 = undefined;

    std.debug.print("Adding {} points...\n", .{num_points});

    for (0..num_points) |i| {
        const x = @as(f32, @floatFromInt(i)) * 800.0 / @as(f32, @floatFromInt(num_points));
        const y = @sin(@as(f32, @floatFromInt(i)) * 0.2) * 50.0;
        points[i] = try buffer.addPointF(x, y);
    }

    // Move to first point
    try buffer.add(.{ .move_to = .{ .point = points[0] } });

    // Draw lines to all other points
    for (points[1..]) |point_idx| {
        try buffer.add(.{ .line_to = .{ .point = point_idx } });
    }

    // Fill the path
    try buffer.add(.fill);

    // Restore state
    try buffer.add(.restore);

    // Print statistics
    buffer.stats();

    // Now serialize to fd 3
    std.debug.print("\nSerializing to fd 3...\n", .{});

    // Create file writer for fd 3
    var canvas_file = std.fs.File{ .handle = 3 };
    var writer_buffer: [8192]u8 = undefined;
    var file_writer = canvas_file.writer(&writer_buffer);
    const writer = &file_writer.interface;

    // Serialize - just 4 writeSliceEndian calls!
    try buffer.serialize(writer);
    try writer.flush();

    std.debug.print("Done! Check fd 3 output\n", .{});

    // Calculate sizes
    const point_bytes = buffer.points.items.len * @sizeOf(canvas_buffer.Vec2);
    const rgb_bytes = buffer.rgbs.items.len * 3;
    const cmd_bytes = buffer.commands.len * @sizeOf(canvas_buffer.CanvasBuffer.Command);

    std.debug.print("\nData sizes:\n", .{});
    std.debug.print("  Points: {} entries = {} bytes\n", .{ buffer.points.items.len, point_bytes });
    std.debug.print("  RGBs: {} entries = {} bytes\n", .{ buffer.rgbs.items.len, rgb_bytes });
    std.debug.print("  Commands: {} entries ≈ {} bytes\n", .{ buffer.commands.len, cmd_bytes });

    const total = point_bytes + rgb_bytes + cmd_bytes + 12; // 12 bytes for headers
    std.debug.print("  Total: ~{} bytes\n", .{total});

    // Show deduplication efficiency
    const unique_points = buffer.points.items.len;
    const total_point_refs = blk: {
        var count: usize = 0;
        const tags = buffer.commands.slice().items(.tags);
        for (tags) |tag| {
            switch (tag) {
                .move_to, .line_to, .translate => count += 1,
                .arc_to, .create_linear_gradient => count += 2,
                .bezier_curve_to => count += 3,
                else => {},
            }
        }
        break :blk count;
    };

    if (total_point_refs > 0) {
        const reuse_factor = @as(f32, @floatFromInt(total_point_refs)) / @as(f32, @floatFromInt(unique_points));
        std.debug.print("\nPoint reuse factor: {d:.2}x\n", .{reuse_factor});
    }
}
