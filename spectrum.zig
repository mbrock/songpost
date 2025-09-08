const std = @import("std");

const canvas = @import("canvas.zig");
const canvas_cmd = @import("canvas_cmd.zig");

// Canvas state
var canvas_width: i16 = 800;
var canvas_height: i16 = 400;

// Configuration
const num_bars: i16 = 128;
const amplitude_power: f32 = 2.2; // final shaping after preprocessing
const height_scale: f32 = 0.8;
// Preprocessing parameters
const smooth_kernel = [_]f32{ 1.0, 2.0, 3.0, 2.0, 1.0 }; // 5-tap triangle
const tilt_k: f32 = 0.45; // gentler highs emphasis
const tilt_bias: f32 = 0.60; // baseline lift
const gamma_pre: f32 = 0.8; // perceptual expansion (< 1)
var spectral_centroid_hz: f32 = 0.0; // per-frame timbre hint
var dbg_pre_max: f32 = 0.0; // debug: max before shaping
var dbg_post_max: f32 = 0.0; // debug: max after shaping
// Scratch buffers to avoid per-frame allocations
const MAX_BINS: usize = 4096;
var scratch_raw: [MAX_BINS]f32 = undefined;
var scratch_bins: [MAX_BINS]f32 = undefined;
var scratch_stab: [MAX_BINS]f32 = undefined; // stability per bin for last frame
var input_buf_f32: [MAX_BINS]f32 = undefined; // JS writes float bins here
var ema_fast: [MAX_BINS]f32 = [_]f32{0} ** MAX_BINS;
var ema_slow: [MAX_BINS]f32 = [_]f32{0} ** MAX_BINS;
var ema_init_len: usize = 0;
// presence-peak tracks
const MAX_TRACKS: usize = 3;
const Track = struct { active: bool, bin: usize, age: u16, life: u16 };
var tracks: [MAX_TRACKS]Track = [_]Track{.{ .active = false, .bin = 0, .age = 0, .life = 0 }} ** MAX_TRACKS;
const taper_edges_percent: f32 = 0.1;
const base_line_width: u16 = 4;
const fill_opacity: f32 = 0.1;
const stroke_opacity: f32 = 0.7;

// Audio info and processing params
var sample_rate_hz: f32 = 44100.0;
var map_alpha_cfg: f32 = 1.0; // bin index mapping exponent (<1 → more highs)

// presence band and tracker tuning (runtime adjustable)
var cfg_nms_radius: usize = 6;
var cfg_gate_bins: usize = 12;

// Animation state
var timer: ?std.time.Timer = null;
var color_speed: f32 = 30;
var color_hue_shift: f32 = 0;
var db_min: f32 = -100.0;
var db_max: f32 = -30.0;

// Use types from canvas module
const Point = canvas.Point;

export fn _initialize() void {}

export fn spectrum_init(canvas_ref: i32) void {
    timer = std.time.Timer.start() catch null;
    _ = canvas_ref; // Suppress unused variable warning
}

pub export fn spectrum_set_canvas_size(width: i16, height: i16) void {
    canvas_width = width;
    canvas_height = height;
}

fn createRainbowGradient(c: canvas_cmd.BufferedCanvas, x0: i16, y0: i16, x1: i16, y1: i16, opacity: f32) !void {
    try c.createLinearGradient(x0, y0, x1, y1);

    // Base hue: by timbre (spectral centroid) if available, otherwise by time
    var base_hue: f32 = 0;
    const use_time = true;

    if (use_time) {
        var time: f32 = 0;
        if (timer) |*t| {
            const elapsed_ns = t.read();
            time = @as(f32, @floatFromInt(elapsed_ns)) / 1_000_000_000.0;
        }
        base_hue = @mod(time * color_speed + color_hue_shift, 360.0);
    }

    const num_stops: u32 = 5;
    var i: u32 = 0;
    while (i < num_stops) : (i += 1) {
        const position = @as(f32, @floatFromInt(i)) / @as(f32, @floatFromInt(num_stops - 1));
        const stop_hue = @mod(base_hue + position * 60.0, 360.0);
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

    c.beginPath() catch return;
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

pub export fn spectrum_version() i32 {
    return 3;
}

// Return a stable pointer for Float32 input bins (JS writes here before draw)
pub export fn spectrum_input_ptr_f32() u32 {
    return @intFromPtr(&input_buf_f32[0]);
}

//
// Simple, stable arc renderer for Float32 (dB) bins.
// No AGC/tracking; minimal smoothing + perceptual mapping.
//
pub export fn spectrum_draw_arc_simple_f32(canvas_ref: i32, data_ptr: [*]const f32, data_len: u16) void {
    const c = canvas_cmd.getBufferedCanvas(canvas_ref);
    canvas_cmd.canvas_cmd_reset();

    // Clear background with light fade
    c.setFillStyle(0, 0, 0, @round(65535 * 0.01)) catch return;
    c.fillRect(0, 0, canvas_width, canvas_height) catch return;
    if (data_len == 0) {
        canvas_cmd.canvas_cmd_flush();
        return;
    }

    // Normalize to [0..1] using db_min/max, then 5-tap smooth
    const n: usize = data_len;
    const denom_db = if (db_max > db_min) db_max - db_min else 1.0;
    const out_len: usize = if (n > MAX_BINS) MAX_BINS else n;
    var i: usize = 0;
    while (i < out_len) : (i += 1) {
        var norm = (data_ptr[i] - db_min) / denom_db;
        if (norm < 0.0) norm = 0.0;
        if (norm > 1.0) norm = 1.0;
        scratch_raw[i] = norm;
    }
    // Triangular smooth
    i = 0;
    while (i < out_len) : (i += 1) {
        var acc: f32 = 0.0;
        var wsum: f32 = 0.0;
        var k: i32 = -2;
        while (k <= 2) : (k += 1) {
            const idx = @as(i32, @intCast(i)) + k;
            if (idx >= 0 and @as(usize, @intCast(idx)) < out_len) {
                const w = smooth_kernel[@as(usize, @intCast(k + 2))];
                acc += scratch_raw[@as(usize, @intCast(idx))] * w;
                wsum += w;
            }
        }
        scratch_bins[i] = if (wsum > 0) acc / wsum else scratch_raw[i];
    }

    // Build points using perceptual mapping to emphasize highs
    var points: [num_bars]Point = undefined;
    const nb: usize = @intCast(num_bars);
    const half_h: i16 = @divFloor(canvas_height, 2);
    //const half_w: i16 = @divFloor(canvas_width, 2);
    const denom_idx: f32 = if (out_len > 1) @as(f32, @floatFromInt(out_len - 1)) else 1.0;
    i = 0;
    while (i < nb) : (i += 1) {
        const t = @as(f32, @floatFromInt(i)) / @as(f32, @floatFromInt(nb - 1));
        const q = std.math.pow(f32, t, map_alpha_cfg);
        const di: usize = @min(out_len - 1, @as(usize, @intFromFloat(@floor(q * denom_idx))));
        const x = @as(i16, @intCast(i)) * @divFloor(canvas_width, num_bars - 1);
        const amp = scratch_bins[di] * height_scale;
        const y: i16 = -@as(i16, @intFromFloat(@floor(amp * @as(f32, @floatFromInt(half_h)))));
        points[i] = Point{ .x = x, .y = y };
    }

    // Draw

    if (fill_opacity > 0) {
        c.save() catch return;
        c.translate(100, half_h) catch return;
        //c.rotate(std.math.degreesToRadians(-90)) catch return;
        //c.translate(0) catch return;
        createRainbowGradient(c, 0, -canvas_height, 0, 0, fill_opacity) catch return;
        c.setFillGradient() catch return;
        const first = points[0];
        const last = points[nb - 1];
        drawArcPath(c, points[0..]) catch return;
        c.lineTo(last.x, 0) catch return;
        c.lineTo(first.x, 0) catch return;
        c.closePath() catch return;
        c.fill() catch return;
        c.save() catch return;
        c.scale(1, -1) catch return;
        drawArcPath(c, points[0..]) catch return;
        c.lineTo(last.x, 0) catch return;
        c.lineTo(first.x, 0) catch return;
        c.closePath() catch return;
        c.fill() catch return;
        c.restore() catch return;
    }
    c.setStrokeStyle(255, 255, 255, @round(65535 * 0.95)) catch return;
    c.setLineWidth(base_line_width) catch return;
    drawArcPath(c, points[0..]) catch return;
    c.stroke() catch return;
    c.save() catch return;
    c.scale(1, -1) catch return;
    drawArcPath(c, points[0..]) catch return;
    c.stroke() catch return;
    c.restore() catch return;
    c.restore() catch return;
    canvas_cmd.canvas_cmd_flush();
}
