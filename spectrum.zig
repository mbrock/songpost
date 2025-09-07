const std = @import("std");
const canvas = @import("canvas.zig");
const canvas_cmd = @import("canvas_cmd.zig");

// Canvas state
var canvas_width: i16 = 800;
var canvas_height: i16 = 400;

// Configuration
const num_bars: u32 = 64;
const amplitude_power: f32 = 2.2;
const height_scale: f32 = 0.8;
const taper_edges_percent: f32 = 0.1;
const line_width: u16 = 2;
const fill_opacity: f32 = 0.4;
const stroke_opacity: f32 = 0.7;

// Animation state
var timer: ?std.time.Timer = null;
var color_speed: f32 = 30;
var color_hue_shift: f32 = 0;

// Use types from canvas module
const Point = canvas.Point;

export fn _initialize() void {
    std.debug.print("initializing wasi reactor\n", .{});
}

export fn spectrum_init(canvas_ref: i32) void {
    timer = std.time.Timer.start() catch null;
    _ = canvas_ref; // Suppress unused variable warning
}

export fn spectrum_test() i32 {
    return 42;
}

export fn spectrum_set_canvas_size(width: i16, height: i16) void {
    canvas_width = width;
    canvas_height = height;
}

fn createRainbowGradient(c: canvas_cmd.BufferedCanvas, x0: i16, y0: i16, x1: i16, y1: i16, opacity: f32) !void {
    try c.createLinearGradient(x0, y0, x1, y1);

    // Get elapsed time in seconds using std.time.Timer
    var time: f32 = 0;
    if (timer) |*t| {
        const elapsed_ns = t.read();
        time = @as(f32, @floatFromInt(elapsed_ns)) / 1_000_000_000.0;
    }
    const hue = @mod(time * color_speed + color_hue_shift, 360.0);

    const num_stops: u32 = 5;
    var i: u32 = 0;
    while (i < num_stops) : (i += 1) {
        const position = @as(f32, @floatFromInt(i)) / @as(f32, @floatFromInt(num_stops - 1));
        const stop_hue = @mod(hue + position * 60.0, 360.0);
        const lightness = 0.5 + position * 0.3;
        const alpha = opacity * (1.0 - position * 0.3);

        const rgb = canvas.hslToRgb(stop_hue, 0.8, lightness);
        try c.addColorStop(
            @intFromFloat(@floor(position * 65535)),
            rgb.r,
            rgb.g,
            rgb.b,
            @intFromFloat(@floor(alpha * 65535)),
        );
    }
}

fn drawArcPath(c: canvas_cmd.BufferedCanvas, points: []const Point) !void {
    if (points.len == 0) return;

    try c.beginPath();
    try c.moveTo(points[0].x, points[0].y);

    var i: usize = 1;
    while (i < points.len) : (i += 1) {
        const current = points[i];
        const prev = points[i - 1];
        const dx = current.x - prev.x;
        const dy = current.y - prev.y;
        const radius = dx >> 1;

        if (@abs(dy) > radius << 1) {
            const going_down = dy > 0;
            const x1 = prev.x + radius;
            const y1 = prev.y;
            const x2 = current.x - radius;
            const y2 = current.y;

            if (going_down) {
                try c.arcTo(x1, y1, x1, y1 + radius, @abs(radius));
                try c.lineTo(x2, y2 - radius);
                try c.arcTo(x2, y2, current.x, current.y, @abs(radius));
            } else {
                try c.arcTo(x1, y1, x1, y1 - radius, @abs(radius));
                try c.lineTo(x2, y2 + radius);
                try c.arcTo(x2, y2, current.x, current.y, @abs(radius));
            }
        } else if (@abs(dy) > 0) {
            const x1 = prev.x + radius;
            const y1 = prev.y;
            const x2 = current.x - radius;
            const y2 = current.y;
            try c.bezierCurveTo(x1, y1, x2, y2, current.x, current.y);
        } else {
            try c.lineTo(current.x, current.y);
        }
    }
}

export fn spectrum_draw_arc(canvas_ref: i32, data_ptr: [*]const u8, data_len: usize) void {
    const c = canvas_cmd.getBufferedCanvas(canvas_ref);

    // Reset command buffer for new frame
    canvas_cmd.canvas_cmd_reset();

    // Clear with slight fade for trail effect
    c.setFillStyle(0, 0, 0, @round(65535 * 0.05)) catch return;
    c.fillRect(0, 0, canvas_width, canvas_height) catch return;

    if (data_len == 0) {
        // Still flush even if no data to render the clear
        canvas_cmd.canvas_cmd_flush();
        return;
    }

    // Create points array on stack
    var points: [num_bars]Point = undefined;

    // Calculate points
    //const taper_width = num_bars;
    var i: u32 = 0;
    while (i < num_bars) : (i += 1) {
        const data_index = (i * data_len) / num_bars;
        if (data_index >= data_len) break;

        const x = @divFloor(canvas_width, @as(i16, @intCast(num_bars - 1)));

        // Get amplitude and apply power curve
        var amplitude = @as(f32, @floatFromInt(data_ptr[data_index])) / 255.0;
        amplitude = std.math.pow(f32, amplitude, amplitude_power);

        // // Taper edges
        // const fi = @as(f32, @floatFromInt(i));
        // if (fi < taper_width) {
        //     amplitude *= fi / taper_width;
        // } else if (fi >= @as(f32, @floatFromInt(num_bars)) - taper_width) {
        //     amplitude *= (@as(f32, @floatFromInt(num_bars)) - fi - 1.0) / taper_width;
        // }

        const y = canvas_height * @as(i16, @round(height_scale * 10));
        points[i] = Point{ .x = x, .y = y };
    }

    // Save canvas state
    c.save() catch return;

    // Move to vertical center
    c.translate(0, canvas_height << 1) catch return;

    // Draw filled shape
    if (fill_opacity > 0) {
        createRainbowGradient(c, 0, -canvas_height, 0, 0, fill_opacity) catch return;
        c.setFillGradient() catch return;
        drawArcPath(c, points[0..num_bars]) catch return;
        c.fill() catch return;

        // Mirror below
        c.save() catch return;
        c.scale(1, -1) catch return;
        drawArcPath(c, points[0..num_bars]) catch return;
        c.fill() catch return;
        c.restore() catch return;
    }

    // Draw stroke
    if (stroke_opacity > 0) {
        createRainbowGradient(c, 0, -canvas_height, 0, 0, stroke_opacity) catch return;
        c.setStrokeGradient() catch return;
        c.setLineWidth(line_width) catch return;
        drawArcPath(c, points[0..num_bars]) catch return;
        c.stroke() catch return;

        // Mirror below
        c.save() catch return;
        c.scale(1, -1) catch return;
        drawArcPath(c, points[0..num_bars]) catch return;
        c.stroke() catch return;
        c.restore() catch return;
    }

    // Restore canvas state
    c.restore() catch return;

    // Flush all commands in one batch!
    canvas_cmd.canvas_cmd_flush();
}

// Keep the simple bar version for comparison
export fn spectrum_draw_bars(canvas_ref: i32, data_ptr: [*]const u8, data_len: usize, bars: i16) void {
    const c = canvas_cmd.getBufferedCanvas(canvas_ref);

    // Reset command buffer for new frame
    canvas_cmd.canvas_cmd_reset();

    c.setFillStyle(0, 0, 0, 65535 / 10) catch return;
    c.fillRect(0, 0, canvas_width, canvas_height) catch return;

    if (data_len == 0 or bars == 0) {
        canvas_cmd.canvas_cmd_flush();
        return;
    }

    const bar_width = @divFloor(canvas_width, bars);
    const max_height = canvas_height - 1000;

    c.save() catch return;
    c.translate(0, @divFloor(canvas_height, 2)) catch return;

    var i: usize = 0;
    while (i < bars) : (i += 1) {
        const data_index = @divFloor(i * data_len, @as(u32, @intCast(bars)));
        if (data_index >= data_len) break;

        const value = data_ptr[data_index] * 100;
        const bar_height = value * max_height;

        const x = @as(i16, @intCast(i)) * @as(i16, @intCast(bar_width));
        // const hue_factor = @as(f32, @floatFromInt(i)) / @as(f32, @floatFromInt(bars));
        // const r = @as(u8, @intFromFloat(255.0 * (1.0 - hue_factor)));
        // const g = @as(u8, @intFromFloat(255.0 * std.math.sin(hue_factor * 3.14159)));
        // const b = @as(u8, @intFromFloat(255.0 * hue_factor));

        c.setFillStyle(10, 20, 30, @round(65536 * 0.8)) catch return;
        c.fillRect(x, @divFloor(-bar_height, 2), bar_width, @divExact(-bar_height, 2)) catch return;

        c.setFillStyle(10, 20, 30, @round(65536 * 0.4)) catch return;
        c.fillRect(x, @divFloor(-bar_height, 2), bar_width, @divFloor(-bar_height, 2)) catch return;
    }

    c.restore() catch return;

    // Flush all commands in one batch!
    canvas_cmd.canvas_cmd_flush();
}
