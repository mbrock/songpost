const std = @import("std");
const canvas_cmd = @import("canvas_cmd.zig");

// Canvas command dumper - reads binary canvas commands and prints them
// Usage:
//   ./canvasdump < canvas_commands.bin
//   ./spectrum 3>&1 >/dev/null | ./canvasdump
//   cat recording.bin | ./canvasdump

pub fn main() !void {
    // Use file descriptors directly - stdout is fd 1, stdin is fd 0
    var stdout_file = std.fs.File{ .handle = 1 };
    var stdout_buffer: [8192]u8 = undefined;
    var stdout_writer = stdout_file.writer(&stdout_buffer);
    const stdout = &stdout_writer.interface;

    // Create a buffered reader for stdin
    var stdin_file = std.fs.File{ .handle = 0 };
    var buffer: [8192]u8 = undefined;
    var stdin_reader = stdin_file.reader(&buffer);
    const reader = &stdin_reader.interface;

    try stdout.print("Canvas Command Dump\n", .{});
    try stdout.print("===================\n\n", .{});

    var cmd_count: usize = 0;
    var total_bytes: usize = 0;

    // Read commands until EOF
    while (true) {
        // Try to read a command header
        const header = reader.takeStruct(canvas_cmd.CanvasCommandHeader, .little) catch |err| switch (err) {
            error.EndOfStream => break,
            else => return err,
        };

        total_bytes += @sizeOf(canvas_cmd.CanvasCommandHeader);

        // Print command header
        try stdout.print("[{d:4}] {s:<20} (ref={d})\n", .{
            cmd_count,
            @tagName(header.op),
            header.canvas_ref,
        });

        // Read and print parameters based on opcode
        switch (header.op) {
            .fill_rect, .clear_rect => {
                const params = try reader.takeStruct(canvas_cmd.RectParams, .little);
                total_bytes += @sizeOf(canvas_cmd.RectParams);
                try stdout.print("       x={d:.2}, y={d:.2}, w={d:.2}, h={d:.2}\n", .{
                    params.x, params.y, params.w, params.h,
                });
            },

            .set_fill_style => {
                const params = try reader.takeStruct(canvas_cmd.ColorParams, .little);
                total_bytes += @sizeOf(canvas_cmd.ColorParams);
                try stdout.print("       rgba({d}, {d}, {d}, {d:.2})\n", .{
                    params.r, params.g, params.b, params.a,
                });
            },

            .translate, .scale, .move_to, .line_to => {
                const params = try reader.takeStruct(canvas_cmd.PointParams, .little);
                total_bytes += @sizeOf(canvas_cmd.PointParams);
                try stdout.print("       x={d:.2}, y={d:.2}\n", .{
                    params.x, params.y,
                });
            },

            .arc_to => {
                const params = try reader.takeStruct(canvas_cmd.ArcParams, .little);
                total_bytes += @sizeOf(canvas_cmd.ArcParams);
                try stdout.print("       x1={d:.2}, y1={d:.2}, x2={d:.2}, y2={d:.2}, radius={d:.2}\n", .{
                    params.x1, params.y1, params.x2, params.y2, params.radius,
                });
            },

            .bezier_curve_to => {
                const params = try reader.takeStruct(canvas_cmd.BezierParams, .little);
                total_bytes += @sizeOf(canvas_cmd.BezierParams);
                try stdout.print("       cp1=({d:.2}, {d:.2}), cp2=({d:.2}, {d:.2}), end=({d:.2}, {d:.2})\n", .{
                    params.cp1x, params.cp1y, params.cp2x, params.cp2y, params.x, params.y,
                });
            },

            .create_linear_gradient => {
                const params = try reader.takeStruct(canvas_cmd.GradientParams, .little);
                total_bytes += @sizeOf(canvas_cmd.GradientParams);
                try stdout.print("       from ({d:.2}, {d:.2}) to ({d:.2}, {d:.2})\n", .{
                    params.x0, params.y0, params.x1, params.y1,
                });
            },

            .add_color_stop => {
                const params = try reader.takeStruct(canvas_cmd.ColorStopParams, .little);
                total_bytes += @sizeOf(canvas_cmd.ColorStopParams);
                try stdout.print("       position={d:.2}, rgba({d}, {d}, {d}, {d:.2})\n", .{
                    params.position, params.r, params.g, params.b, params.a,
                });
            },

            .set_line_width => {
                const params = try reader.takeStruct(packed struct { value: f32 }, .little);
                total_bytes += @sizeOf(f32);
                try stdout.print("       width={d:.2}\n", .{params.value});
            },

            .save, .restore, .begin_path, .close_path, .fill, .stroke, .set_fill_gradient, .set_stroke_gradient => {
                // No parameters
            },
        }

        cmd_count += 1;
    }

    try stdout.print("\n===================\n", .{});
    try stdout.print("Total: {d} commands, {d} bytes\n", .{ cmd_count, total_bytes });

    // Print size breakdown
    try stdout.print("\nSize Analysis:\n", .{});
    try stdout.print("  Header size: {d} bytes\n", .{@sizeOf(canvas_cmd.CanvasCommandHeader)});
    try stdout.print("  RectParams: {d} bytes\n", .{@sizeOf(canvas_cmd.RectParams)});
    try stdout.print("  ColorParams: {d} bytes\n", .{@sizeOf(canvas_cmd.ColorParams)});
    try stdout.print("  PointParams: {d} bytes\n", .{@sizeOf(canvas_cmd.PointParams)});
    try stdout.print("  Average bytes per command: {d:.1}\n", .{
        if (cmd_count > 0) @as(f32, @floatFromInt(total_bytes)) / @as(f32, @floatFromInt(cmd_count)) else 0,
    });
}
