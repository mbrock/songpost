const std = @import("std");
const canvas_cmd = @import("canvas_cmd.zig");

// Test program that generates typical spectrum visualization commands
// This simulates what the real spectrum visualizer generates
// Run: ./test_spectrum_native 3>spectrum_test.bin

pub fn main() !void {
    std.debug.print("Generating spectrum test pattern...\n", .{});

    // Get a buffered canvas for ref 0
    const canvas = canvas_cmd.getBufferedCanvas(0);

    // Simulate a few frames of spectrum drawing
    var frame: u32 = 0;
    while (frame < 3) : (frame += 1) {
        std.debug.print("Frame {}\n", .{frame});

        // Clear with fade effect (typical for spectrum)
        try canvas.setFillStyle(0, 0, 0, 0.05);
        try canvas.fillRect(0, 0, 800, 400);

        // Save state
        try canvas.save();

        // Translate to center for spectrum
        try canvas.translate(0, 200);

        // Draw spectrum path (upper)
        try canvas.createLinearGradient(0, -160, 0, 0);

        // Add rainbow gradient stops
        try canvas.addColorStop(0.0, 255, 0, 128, 0.4);
        try canvas.addColorStop(0.2, 255, 128, 0, 0.4);
        try canvas.addColorStop(0.4, 255, 255, 0, 0.4);
        try canvas.addColorStop(0.6, 0, 255, 128, 0.4);
        try canvas.addColorStop(0.8, 0, 128, 255, 0.4);
        try canvas.addColorStop(1.0, 128, 0, 255, 0.4);

        try canvas.setFillGradient();

        // Begin spectrum path
        try canvas.beginPath();
        try canvas.moveTo(0, 0);

        // Generate 64 points like the real spectrum
        const num_bars = 64;
        var i: u32 = 0;
        while (i < num_bars) : (i += 1) {
            const x = (@as(f32, @floatFromInt(i)) * 800.0) / @as(f32, @floatFromInt(num_bars - 1));

            // Simulate frequency amplitude with some fake pattern
            const amplitude = @sin(@as(f32, @floatFromInt(i + frame * 10)) * 0.3) * 0.5 + 0.3;
            const y = -amplitude * 150.0;

            if (i == 0) {
                try canvas.moveTo(x, y);
            } else {
                // Use lineTo for most points
                if (i % 3 == 0) {
                    try canvas.lineTo(x, y);
                } else {
                    // Sometimes use arcTo for smoother curves
                    const prev_x = (@as(f32, @floatFromInt(i - 1)) * 800.0) / @as(f32, @floatFromInt(num_bars - 1));
                    const mid_x = (prev_x + x) / 2.0;
                    try canvas.arcTo(mid_x, y, x, y, 10.0);
                }
            }
        }

        // Close and fill
        try canvas.fill();

        // Mirror below (typical spectrum pattern)
        try canvas.save();
        try canvas.scale(1, -1);

        // Redraw the same path
        try canvas.beginPath();
        try canvas.moveTo(0, 0);

        i = 0;
        while (i < num_bars) : (i += 1) {
            const x = (@as(f32, @floatFromInt(i)) * 800.0) / @as(f32, @floatFromInt(num_bars - 1));
            const amplitude = @sin(@as(f32, @floatFromInt(i + frame * 10)) * 0.3) * 0.5 + 0.3;
            const y = -amplitude * 150.0;

            if (i == 0) {
                try canvas.moveTo(x, y);
            } else {
                try canvas.lineTo(x, y);
            }
        }

        try canvas.fill();
        try canvas.restore();

        // Now add stroke on top
        try canvas.createLinearGradient(0, -160, 0, 0);
        try canvas.addColorStop(0.0, 255, 0, 128, 0.7);
        try canvas.addColorStop(0.5, 0, 255, 255, 0.7);
        try canvas.addColorStop(1.0, 255, 0, 255, 0.7);
        try canvas.setStrokeGradient();
        try canvas.setLineWidth(2.0);

        // Stroke the upper path
        try canvas.beginPath();
        try canvas.moveTo(0, 0);

        i = 0;
        while (i < num_bars) : (i += 1) {
            const x = (@as(f32, @floatFromInt(i)) * 800.0) / @as(f32, @floatFromInt(num_bars - 1));
            const amplitude = @sin(@as(f32, @floatFromInt(i + frame * 10)) * 0.3) * 0.5 + 0.3;
            const y = -amplitude * 150.0;

            if (i == 0) {
                try canvas.moveTo(x, y);
            } else {
                try canvas.lineTo(x, y);
            }
        }

        try canvas.stroke();

        // Stroke the lower mirror
        try canvas.save();
        try canvas.scale(1, -1);

        try canvas.beginPath();
        try canvas.moveTo(0, 0);

        i = 0;
        while (i < num_bars) : (i += 1) {
            const x = (@as(f32, @floatFromInt(i)) * 800.0) / @as(f32, @floatFromInt(num_bars - 1));
            const amplitude = @sin(@as(f32, @floatFromInt(i + frame * 10)) * 0.3) * 0.5 + 0.3;
            const y = -amplitude * 150.0;

            if (i == 0) {
                try canvas.moveTo(x, y);
            } else {
                try canvas.lineTo(x, y);
            }
        }

        try canvas.stroke();
        try canvas.restore();

        // Restore main state
        try canvas.restore();

        // Flush this frame
        canvas_cmd.canvas_cmd_flush();
    }

    std.debug.print("Done! Generated {} frames\n", .{frame});

    const size = canvas_cmd.canvas_cmd_buffer_size();
    std.debug.print("Final buffer size: {} bytes\n", .{size});
}
