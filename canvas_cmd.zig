const std = @import("std");
const canvas = @import("canvas.zig");
const canvas_buffer = @import("canvas_buffer.zig");

// Command opcodes for all canvas operations
pub const CanvasOp = enum(u8) {
    // Basic drawing
    fill_rect,
    clear_rect,
    set_fill_style,

    // Transformations
    save,
    restore,
    translate,
    scale,

    // Path operations
    begin_path,
    move_to,
    line_to,
    arc_to,
    bezier_curve_to,
    close_path,
    fill,
    stroke,

    // Gradient operations
    create_linear_gradient,
    add_color_stop,
    set_fill_gradient,
    set_stroke_gradient,
    set_line_width,
};

// Command structures using packed struct to eliminate padding
pub const CanvasCommandHeader = packed struct {
    op: CanvasOp,
    canvas_ref: i32,
};

pub const Vec2 = packed struct { x: f32, y: f32 };
pub const Rect = packed struct { x: f32, y: f32, w: f32, h: f32 };
pub const Rgba = packed struct { r: u8, g: u8, b: u8, a: f32 };
pub const Stop = packed struct { p: f32, r: u8, g: u8, b: u8, a: f32 };
pub const Grad = packed struct { x0: f32, y0: f32, x1: f32, y1: f32 };
pub const Arc5 = packed struct { x1: f32, y1: f32, x2: f32, y2: f32, r: f32 };
pub const Bezi = packed struct { px1: f32, py1: f32, px2: f32, py2: f32, x: f32, y: f32 };

// Global canvas buffer and writer
var global_buffer: canvas_buffer.CanvasBuffer = undefined;
var global_allocator: std.mem.Allocator = undefined;

// Canvas is just file descriptor 3!
const CANVAS_FD = 3;

var canvas_file: std.fs.File = undefined;
var canvas_writer_buffer: [8192]u8 = undefined;
var canvas_file_writer: std.fs.File.Writer = undefined;
var canvas_writer: *std.Io.Writer = undefined;
var canvas_initialized = false;

fn ensureCanvasInitialized() void {
    if (!canvas_initialized) {
        // Initialize the global allocator (use heap for now)
        global_allocator = std.heap.page_allocator;

        // Initialize the canvas buffer
        global_buffer = canvas_buffer.CanvasBuffer.init(global_allocator);

        // Create a File from the canvas file descriptor
        canvas_file = std.fs.File{ .handle = CANVAS_FD };

        // Create a buffered writer for the canvas "file"
        canvas_file_writer = canvas_file.writer(&canvas_writer_buffer);
        canvas_writer = &canvas_file_writer.interface;

        canvas_initialized = true;
    }
}

// Buffered canvas that accumulates commands in CanvasBuffer
pub const BufferedCanvas = struct {
    ref: i32,
    buffer: *canvas_buffer.CanvasBuffer,

    pub fn init(ref: i32) BufferedCanvas {
        ensureCanvasInitialized();
        return BufferedCanvas{ .ref = ref, .buffer = &global_buffer };
    }

    pub fn fillRect(self: BufferedCanvas, x: i16, y: i16, w: i16, h: i16) !void {
        // Add the two corner points
        const p1 = try self.buffer.addPoint(x, y);
        const p2 = try self.buffer.addPoint(x + w, y + h);
        try self.buffer.add(.{ .fill_rect = .{ .p1 = p1, .p2 = p2 } });
    }

    pub fn clearRect(self: BufferedCanvas, x: i16, y: i16, w: i16, h: i16) !void {
        const p1 = try self.buffer.addPoint(x, y);
        const p2 = try self.buffer.addPoint(x + w, y + h);
        try self.buffer.add(.{ .clear_rect = .{ .p1 = p1, .p2 = p2 } });
    }

    pub fn setFillStyle(self: BufferedCanvas, r: u8, g: u8, b: u8, a: u16) !void {
        const rgb = try self.buffer.addRgb(r, g, b);
        try self.buffer.add(.{ .set_fill_style = .{ .rgb = rgb, .alpha = a } });
    }

    pub fn setFillColor(self: BufferedCanvas, color: canvas.Color) !void {
        try self.setFillStyle(color.r, color.g, color.b, color.a);
    }

    pub fn setStrokeStyle(self: BufferedCanvas, r: u8, g: u8, b: u8, a: u16) !void {
        const rgb = try self.buffer.addRgb(r, g, b);
        try self.buffer.add(.{ .set_stroke_style = .{ .rgb = rgb, .alpha = a } });
    }

    pub fn save(self: BufferedCanvas) !void {
        try self.buffer.add(.save);
    }

    pub fn restore(self: BufferedCanvas) !void {
        try self.buffer.add(.restore);
    }

    pub fn translate(self: BufferedCanvas, x: i16, y: i16) !void {
        const offset = try self.buffer.addPoint(x, y);
        try self.buffer.add(.{ .translate = .{ .offset = offset } });
    }

    pub fn rotate(self: BufferedCanvas, angle: f32) !void {
        try self.buffer.add(.{ .rotate = .{ .angle = angle } });
    }

    pub fn scale(self: BufferedCanvas, x: i16, y: i16) !void {
        const factors = try self.buffer.addPoint(x, y);
        try self.buffer.add(.{ .scale = .{ .factors = factors } });
    }

    pub fn beginPath(self: BufferedCanvas) !void {
        try self.buffer.add(.begin_path);
    }

    pub fn moveTo(self: BufferedCanvas, x: i16, y: i16) !void {
        const point = try self.buffer.addPoint(x, y);
        try self.buffer.add(.{ .move_to = .{ .point = point } });
    }

    pub fn lineTo(self: BufferedCanvas, x: i16, y: i16) !void {
        const point = try self.buffer.addPoint(x, y);
        try self.buffer.add(.{ .line_to = .{ .point = point } });
    }

    pub fn arcTo(self: BufferedCanvas, x1: i16, y1: i16, x2: i16, y2: i16, radius: u16) !void {
        const p1 = try self.buffer.addPoint(x1, y1);
        const p2 = try self.buffer.addPoint(x2, y2);
        try self.buffer.add(.{ .arc_to = .{
            .p1 = p1,
            .p2 = p2,
            .radius = radius,
        } });
    }

    pub fn bezierCurveTo(self: BufferedCanvas, cp1x: i16, cp1y: i16, cp2x: i16, cp2y: i16, x: i16, y: i16) !void {
        const cp1 = try self.buffer.addPoint(cp1x, cp1y);
        const cp2 = try self.buffer.addPoint(cp2x, cp2y);
        const end = try self.buffer.addPoint(x, y);
        try self.buffer.add(.{ .bezier_curve_to = .{ .cp1 = cp1, .cp2 = cp2, .end = end } });
    }

    pub fn closePath(self: BufferedCanvas) !void {
        try self.buffer.add(.close_path);
    }

    pub fn fill(self: BufferedCanvas) !void {
        try self.buffer.add(.fill);
    }

    pub fn stroke(self: BufferedCanvas) !void {
        try self.buffer.add(.stroke);
    }

    pub fn createLinearGradient(self: BufferedCanvas, x0: i16, y0: i16, x1: i16, y1: i16) !void {
        const p1 = try self.buffer.addPoint(x0, y0);
        const p2 = try self.buffer.addPoint(x1, y1);
        try self.buffer.add(.{ .create_linear_gradient = .{ .p1 = p1, .p2 = p2 } });
    }

    pub fn addColorStop(self: BufferedCanvas, position: u16, r: u8, g: u8, b: u8, a: u16) !void {
        _ = a; // Alpha in gradient stops is handled differently
        const rgb = try self.buffer.addRgb(r, g, b);
        try self.buffer.add(.{ .add_color_stop = .{ .position = position, .rgb = rgb } });
    }

    pub fn setFillGradient(self: BufferedCanvas) !void {
        try self.buffer.add(.set_fill_gradient);
    }

    pub fn setStrokeGradient(self: BufferedCanvas) !void {
        try self.buffer.add(.set_stroke_gradient);
    }

    pub fn setLineWidth(self: BufferedCanvas, width: u16) !void {
        try self.buffer.add(.{ .set_line_width = .{ .width = width } });
    }
};

// Export functions for spectrum.zig to use
pub export fn canvas_cmd_flush() void {
    ensureCanvasInitialized();

    // Serialize the buffer to the writer
    global_buffer.serialize(canvas_writer) catch {};

    // Flush the writer to fd 3
    canvas_writer.flush() catch {};

    // Clear the buffer for next frame
    global_buffer.reset();
}

pub export fn canvas_cmd_reset() void {
    ensureCanvasInitialized();
    // Reset is now just a flush since we're using file I/O
    canvas_writer.flush() catch {};
}

pub export fn canvas_cmd_buffer_size() usize {
    ensureCanvasInitialized();
    return canvas_writer.buffered().len;
}

// Helper to get a buffered canvas for a given ref
pub fn getBufferedCanvas(ref: i32) BufferedCanvas {
    return BufferedCanvas.init(ref);
}
