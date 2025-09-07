const std = @import("std");

// Basic types for canvas operations
pub const Point = struct {
    x: i16,
    y: i16,
};

pub const Color = struct {
    r: u8,
    g: u8,
    b: u8,
    a: f32 = 1.0,
};

// Canvas struct wrapping all canvas operations
pub const Canvas = struct {
    ref: i32,

    // Basic drawing - all extern functions now take canvas ref as first param
    extern fn canvas_fillRect(ref: i32, x: f32, y: f32, w: f32, h: f32) void;
    extern fn canvas_clearRect(ref: i32, x: f32, y: f32, w: f32, h: f32) void;
    extern fn canvas_setFillStyle(ref: i32, r: u8, g: u8, b: u8, a: f32) void;

    // Transformations
    extern fn canvas_save(ref: i32) void;
    extern fn canvas_restore(ref: i32) void;
    extern fn canvas_translate(ref: i32, x: f32, y: f32) void;
    extern fn canvas_scale(ref: i32, x: f32, y: f32) void;

    // Path operations
    extern fn canvas_beginPath(ref: i32) void;
    extern fn canvas_moveTo(ref: i32, x: f32, y: f32) void;
    extern fn canvas_lineTo(ref: i32, x: f32, y: f32) void;
    extern fn canvas_arcTo(ref: i32, x1: f32, y1: f32, x2: f32, y2: f32, radius: f32) void;
    extern fn canvas_bezierCurveTo(ref: i32, cp1x: f32, cp1y: f32, cp2x: f32, cp2y: f32, x: f32, y: f32) void;
    extern fn canvas_closePath(ref: i32) void;
    extern fn canvas_fill(ref: i32) void;
    extern fn canvas_stroke(ref: i32) void;

    // Gradient operations
    extern fn canvas_createLinearGradient(ref: i32, x0: f32, y0: f32, x1: f32, y1: f32) void;
    extern fn canvas_addColorStop(ref: i32, position: f32, r: u8, g: u8, b: u8, a: f32) void;
    extern fn canvas_setFillGradient(ref: i32) void;
    extern fn canvas_setStrokeGradient(ref: i32) void;
    extern fn canvas_setLineWidth(ref: i32, width: f32) void;

    // Initialize a canvas with a reference index
    pub fn init(ref: i32) Canvas {
        return Canvas{ .ref = ref };
    }

    // Public methods wrapping the externs - now with self param
    pub fn fillRect(self: Canvas, x: f32, y: f32, w: f32, h: f32) void {
        canvas_fillRect(self.ref, x, y, w, h);
    }

    pub fn clearRect(self: Canvas, x: f32, y: f32, w: f32, h: f32) void {
        canvas_clearRect(self.ref, x, y, w, h);
    }

    pub fn setFillStyle(self: Canvas, r: u8, g: u8, b: u8, a: f32) void {
        canvas_setFillStyle(self.ref, r, g, b, a);
    }

    pub fn setFillColor(self: Canvas, color: Color) void {
        canvas_setFillStyle(self.ref, color.r, color.g, color.b, color.a);
    }

    pub fn save(self: Canvas) void {
        canvas_save(self.ref);
    }

    pub fn restore(self: Canvas) void {
        canvas_restore(self.ref);
    }

    pub fn translate(self: Canvas, x: f32, y: f32) void {
        canvas_translate(self.ref, x, y);
    }

    pub fn scale(self: Canvas, x: f32, y: f32) void {
        canvas_scale(self.ref, x, y);
    }

    pub fn beginPath(self: Canvas) void {
        canvas_beginPath(self.ref);
    }

    pub fn moveTo(self: Canvas, x: f32, y: f32) void {
        canvas_moveTo(self.ref, x, y);
    }

    pub fn moveToPoint(self: Canvas, p: Point) void {
        canvas_moveTo(self.ref, p.x, p.y);
    }

    pub fn lineTo(self: Canvas, x: f32, y: f32) void {
        canvas_lineTo(self.ref, x, y);
    }

    pub fn lineToPoint(self: Canvas, p: Point) void {
        canvas_lineTo(self.ref, p.x, p.y);
    }

    pub fn arcTo(self: Canvas, x1: f32, y1: f32, x2: f32, y2: f32, radius: f32) void {
        canvas_arcTo(self.ref, x1, y1, x2, y2, radius);
    }

    pub fn bezierCurveTo(self: Canvas, cp1x: f32, cp1y: f32, cp2x: f32, cp2y: f32, x: f32, y: f32) void {
        canvas_bezierCurveTo(self.ref, cp1x, cp1y, cp2x, cp2y, x, y);
    }

    pub fn closePath(self: Canvas) void {
        canvas_closePath(self.ref);
    }

    pub fn fill(self: Canvas) void {
        canvas_fill(self.ref);
    }

    pub fn stroke(self: Canvas) void {
        canvas_stroke(self.ref);
    }

    pub fn createLinearGradient(self: Canvas, x0: f32, y0: f32, x1: f32, y1: f32) void {
        canvas_createLinearGradient(self.ref, x0, y0, x1, y1);
    }

    pub fn addColorStop(self: Canvas, position: f32, r: u8, g: u8, b: u8, a: f32) void {
        canvas_addColorStop(self.ref, position, r, g, b, a);
    }

    pub fn addColorStopColor(self: Canvas, position: f32, color: Color) void {
        canvas_addColorStop(self.ref, position, color.r, color.g, color.b, color.a);
    }

    pub fn setFillGradient(self: Canvas) void {
        canvas_setFillGradient(self.ref);
    }

    pub fn setStrokeGradient(self: Canvas) void {
        canvas_setStrokeGradient(self.ref);
    }

    pub fn setLineWidth(self: Canvas, width: f32) void {
        canvas_setLineWidth(self.ref, width);
    }

    // Helper function to draw a path from points
    pub fn drawPath(self: Canvas, points: []const Point) void {
        if (points.len == 0) return;

        self.beginPath();
        self.moveToPoint(points[0]);

        for (points[1..]) |point| {
            self.lineToPoint(point);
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
