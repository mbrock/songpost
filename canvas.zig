const std = @import("std");

// Basic types for canvas operations
pub const Point = struct {
    x: f32,
    y: f32,
};

pub const Color = struct {
    r: u8,
    g: u8,
    b: u8,
    a: f32 = 1.0,
};

// Canvas struct wrapping all canvas operations
pub const Canvas = struct {
    // Basic drawing
    extern fn canvas_fillRect(x: f32, y: f32, w: f32, h: f32) void;
    extern fn canvas_clearRect(x: f32, y: f32, w: f32, h: f32) void;
    extern fn canvas_setFillStyle(r: u8, g: u8, b: u8, a: f32) void;

    // Transformations
    extern fn canvas_save() void;
    extern fn canvas_restore() void;
    extern fn canvas_translate(x: f32, y: f32) void;
    extern fn canvas_scale(x: f32, y: f32) void;

    // Path operations
    extern fn canvas_beginPath() void;
    extern fn canvas_moveTo(x: f32, y: f32) void;
    extern fn canvas_lineTo(x: f32, y: f32) void;
    extern fn canvas_arcTo(x1: f32, y1: f32, x2: f32, y2: f32, radius: f32) void;
    extern fn canvas_bezierCurveTo(cp1x: f32, cp1y: f32, cp2x: f32, cp2y: f32, x: f32, y: f32) void;
    extern fn canvas_closePath() void;
    extern fn canvas_fill() void;
    extern fn canvas_stroke() void;

    // Gradient operations
    extern fn canvas_createLinearGradient(x0: f32, y0: f32, x1: f32, y1: f32) void;
    extern fn canvas_addColorStop(position: f32, r: u8, g: u8, b: u8, a: f32) void;
    extern fn canvas_setFillGradient() void;
    extern fn canvas_setStrokeGradient() void;
    extern fn canvas_setLineWidth(width: f32) void;

    // Public methods wrapping the externs
    pub fn fillRect(x: f32, y: f32, w: f32, h: f32) void {
        canvas_fillRect(x, y, w, h);
    }

    pub fn clearRect(x: f32, y: f32, w: f32, h: f32) void {
        canvas_clearRect(x, y, w, h);
    }

    pub fn setFillStyle(r: u8, g: u8, b: u8, a: f32) void {
        canvas_setFillStyle(r, g, b, a);
    }

    pub fn setFillColor(color: Color) void {
        canvas_setFillStyle(color.r, color.g, color.b, color.a);
    }

    pub fn save() void {
        canvas_save();
    }

    pub fn restore() void {
        canvas_restore();
    }

    pub fn translate(x: f32, y: f32) void {
        canvas_translate(x, y);
    }

    pub fn scale(x: f32, y: f32) void {
        canvas_scale(x, y);
    }

    pub fn beginPath() void {
        canvas_beginPath();
    }

    pub fn moveTo(x: f32, y: f32) void {
        canvas_moveTo(x, y);
    }

    pub fn moveToPoint(p: Point) void {
        canvas_moveTo(p.x, p.y);
    }

    pub fn lineTo(x: f32, y: f32) void {
        canvas_lineTo(x, y);
    }

    pub fn lineToPoint(p: Point) void {
        canvas_lineTo(p.x, p.y);
    }

    pub fn arcTo(x1: f32, y1: f32, x2: f32, y2: f32, radius: f32) void {
        canvas_arcTo(x1, y1, x2, y2, radius);
    }

    pub fn bezierCurveTo(cp1x: f32, cp1y: f32, cp2x: f32, cp2y: f32, x: f32, y: f32) void {
        canvas_bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
    }

    pub fn closePath() void {
        canvas_closePath();
    }

    pub fn fill() void {
        canvas_fill();
    }

    pub fn stroke() void {
        canvas_stroke();
    }

    pub fn createLinearGradient(x0: f32, y0: f32, x1: f32, y1: f32) void {
        canvas_createLinearGradient(x0, y0, x1, y1);
    }

    pub fn addColorStop(position: f32, r: u8, g: u8, b: u8, a: f32) void {
        canvas_addColorStop(position, r, g, b, a);
    }

    pub fn addColorStopColor(position: f32, color: Color) void {
        canvas_addColorStop(position, color.r, color.g, color.b, color.a);
    }

    pub fn setFillGradient() void {
        canvas_setFillGradient();
    }

    pub fn setStrokeGradient() void {
        canvas_setStrokeGradient();
    }

    pub fn setLineWidth(width: f32) void {
        canvas_setLineWidth(width);
    }

    // Helper function to draw a path from points
    pub fn drawPath(points: []const Point) void {
        if (points.len == 0) return;

        beginPath();
        moveToPoint(points[0]);

        for (points[1..]) |point| {
            lineToPoint(point);
        }
    }
};

// Color helper functions
pub fn hslToRgb(h: f32, s: f32, l: f32) Color {
    const c = (1.0 - @abs(2.0 * l - 1.0)) * s;
    const h_prime = h / 60.0;
    const x = c * (1.0 - @abs(@mod(h_prime, 2.0) - 1.0));
    const m = l - c / 2.0;

    var r: f32 = 0;
    var g: f32 = 0;
    var b: f32 = 0;

    if (h_prime < 1) {
        r = c;
        g = x;
        b = 0;
    } else if (h_prime < 2) {
        r = x;
        g = c;
        b = 0;
    } else if (h_prime < 3) {
        r = 0;
        g = c;
        b = x;
    } else if (h_prime < 4) {
        r = 0;
        g = x;
        b = c;
    } else if (h_prime < 5) {
        r = x;
        g = 0;
        b = c;
    } else {
        r = c;
        g = 0;
        b = x;
    }

    return Color{
        .r = @as(u8, @intFromFloat((r + m) * 255)),
        .g = @as(u8, @intFromFloat((g + m) * 255)),
        .b = @as(u8, @intFromFloat((b + m) * 255)),
        .a = 1.0,
    };
}
