const std = @import("std");
const canvas = @import("canvas.zig");

// Canvas state
var canvas_width: f32 = 800;
var canvas_height: f32 = 400;

// Configuration
const num_bars: u32 = 64;
const amplitude_power: f32 = 2.2;
const height_scale: f32 = 0.8;
const taper_edges_percent: f32 = 0.1;
const line_width: f32 = 2;
const fill_opacity: f32 = 0.4;
const stroke_opacity: f32 = 0.7;

// Animation state
var timer: ?std.time.Timer = null;
var color_speed: f32 = 30;
var color_hue_shift: f32 = 0;

// Use Canvas from canvas module
const Canvas = canvas.Canvas;
const Point = canvas.Point;

export fn spectrum_init(canvas_ref: i32) void {
    timer = std.time.Timer.start() catch null;
    _ = canvas_ref; // Suppress unused variable warning
}

export fn spectrum_test() i32 {
    return 42;
}

export fn spectrum_set_canvas_size(width: f32, height: f32) void {
    canvas_width = width;
    canvas_height = height;
}

fn createRainbowGradient(c: Canvas, x0: f32, y0: f32, x1: f32, y1: f32, opacity: f32) void {
    c.createLinearGradient(x0, y0, x1, y1);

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
        c.addColorStop(position, rgb.r, rgb.g, rgb.b, alpha);
    }
}

fn drawArcPath(c: Canvas, points: []const Point) void {
    if (points.len == 0) return;

    c.beginPath();
    c.moveTo(points[0].x, points[0].y);

    var i: usize = 1;
    while (i < points.len) : (i += 1) {
        const current = points[i];
        const prev = points[i - 1];
        const dx = current.x - prev.x;
        const dy = current.y - prev.y;
        const radius = dx / 2.0;

        if (@abs(dy) > radius * 2.0) {
            const going_down = dy > 0;
            const x1 = prev.x + radius;
            const y1 = prev.y;
            const x2 = current.x - radius;
            const y2 = current.y;

            if (going_down) {
                c.arcTo(x1, y1, x1, y1 + radius, radius);
                c.lineTo(x2, y2 - radius);
                c.arcTo(x2, y2, current.x, current.y, radius);
            } else {
                c.arcTo(x1, y1, x1, y1 - radius, radius);
                c.lineTo(x2, y2 + radius);
                c.arcTo(x2, y2, current.x, current.y, radius);
            }
        } else if (@abs(dy) > 0) {
            const x1 = prev.x + radius;
            const y1 = prev.y;
            const x2 = current.x - radius;
            const y2 = current.y;
            c.bezierCurveTo(x1, y1, x2, y2, current.x, current.y);
        } else {
            c.lineTo(current.x, current.y);
        }
    }
}

export fn spectrum_draw_arc(canvas_ref: i32, data_ptr: [*]const u8, data_len: usize) void {
    const c = Canvas.init(canvas_ref);

    // Clear with slight fade for trail effect
    c.setFillStyle(0, 0, 0, 0.05);
    c.fillRect(0, 0, canvas_width, canvas_height);

    if (data_len == 0) return;

    // Create points array on stack
    var points: [num_bars]Point = undefined;

    // Calculate points
    const taper_width = @as(f32, @floatFromInt(num_bars)) * taper_edges_percent;
    var i: u32 = 0;
    while (i < num_bars) : (i += 1) {
        const data_index = (i * data_len) / num_bars;
        if (data_index >= data_len) break;

        const x = (@as(f32, @floatFromInt(i)) * canvas_width) / @as(f32, @floatFromInt(num_bars - 1));

        // Get amplitude and apply power curve
        var amplitude = @as(f32, @floatFromInt(data_ptr[data_index])) / 255.0;
        amplitude = std.math.pow(f32, amplitude, amplitude_power);

        // Taper edges
        const fi = @as(f32, @floatFromInt(i));
        if (fi < taper_width) {
            amplitude *= fi / taper_width;
        } else if (fi >= @as(f32, @floatFromInt(num_bars)) - taper_width) {
            amplitude *= (@as(f32, @floatFromInt(num_bars)) - fi - 1.0) / taper_width;
        }

        const y = -amplitude * canvas_height * height_scale;
        points[i] = Point{ .x = x, .y = y };
    }

    // Save canvas state
    c.save();

    // Move to vertical center
    c.translate(0, canvas_height / 2.0);

    // Draw filled shape
    if (fill_opacity > 0) {
        createRainbowGradient(c, 0, -canvas_height * 0.4, 0, 0, fill_opacity);
        c.setFillGradient();
        drawArcPath(c, points[0..num_bars]);
        c.fill();

        // Mirror below
        c.save();
        c.scale(1, -1);
        drawArcPath(c, points[0..num_bars]);
        c.fill();
        c.restore();
    }

    // Draw stroke
    if (stroke_opacity > 0) {
        createRainbowGradient(c, 0, -canvas_height * 0.4, 0, 0, stroke_opacity);
        c.setStrokeGradient();
        c.setLineWidth(line_width);
        drawArcPath(c, points[0..num_bars]);
        c.stroke();

        // Mirror below
        c.save();
        c.scale(1, -1);
        drawArcPath(c, points[0..num_bars]);
        c.stroke();
        c.restore();
    }

    // Restore canvas state
    c.restore();
}

// Keep the simple bar version for comparison
export fn spectrum_draw_bars(canvas_ref: i32, data_ptr: [*]const u8, data_len: usize, bars: u32) void {
    const c = Canvas.init(canvas_ref);

    c.setFillStyle(0, 0, 0, 0.1);
    c.fillRect(0, 0, canvas_width, canvas_height);

    if (data_len == 0 or bars == 0) return;

    const bar_width = canvas_width / @as(f32, @floatFromInt(bars));
    const max_height = canvas_height * 0.8;

    c.save();
    c.translate(0, canvas_height / 2);

    var i: u32 = 0;
    while (i < bars) : (i += 1) {
        const data_index = (i * data_len) / bars;
        if (data_index >= data_len) break;

        const value = @as(f32, @floatFromInt(data_ptr[data_index])) / 255.0;
        const bar_height = value * max_height;

        const x = @as(f32, @floatFromInt(i)) * bar_width;
        const hue_factor = @as(f32, @floatFromInt(i)) / @as(f32, @floatFromInt(bars));
        const r = @as(u8, @intFromFloat(255.0 * (1.0 - hue_factor)));
        const g = @as(u8, @intFromFloat(255.0 * std.math.sin(hue_factor * 3.14159)));
        const b = @as(u8, @intFromFloat(255.0 * hue_factor));

        c.setFillStyle(r, g, b, 0.8);
        c.fillRect(x, -bar_height / 2, bar_width * 0.8, -bar_height / 2);

        c.setFillStyle(r, g, b, 0.4);
        c.fillRect(x, bar_height / 2, bar_width * 0.8, bar_height / 2);
    }

    c.restore();
}
