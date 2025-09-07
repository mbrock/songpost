const std = @import("std");
const canvas = @import("canvas.zig");

// Canvas is just file descriptor 3!
const CANVAS_FD = 3;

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

pub const RectParams = packed struct {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
};

pub const ColorParams = packed struct {
    r: u8,
    g: u8,
    b: u8,
    a: f32,
};

pub const PointParams = packed struct {
    x: f32,
    y: f32,
};

pub const ArcParams = packed struct {
    x1: f32,
    y1: f32,
    x2: f32,
    y2: f32,
    radius: f32,
};

pub const BezierParams = packed struct {
    cp1x: f32,
    cp1y: f32,
    cp2x: f32,
    cp2y: f32,
    x: f32,
    y: f32,
};

pub const GradientParams = packed struct {
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
};

pub const ColorStopParams = packed struct {
    position: f32,
    r: u8,
    g: u8,
    b: u8,
    a: f32,
};

// Global canvas file and writer
var canvas_file: std.fs.File = undefined;
var canvas_writer_buffer: [8192]u8 = undefined;
var canvas_file_writer: std.fs.File.Writer = undefined;
var canvas_writer: *std.Io.Writer = undefined;
var canvas_initialized = false;

fn ensureCanvasInitialized() void {
    if (!canvas_initialized) {
        // Create a File from the canvas file descriptor
        canvas_file = std.fs.File{ .handle = CANVAS_FD };

        // Create a buffered writer for the canvas "file"
        canvas_file_writer = canvas_file.writer(&canvas_writer_buffer);
        canvas_writer = &canvas_file_writer.interface;

        canvas_initialized = true;
        // Canvas initialized as fd 3
    }
}

// Buffered canvas that writes commands to the canvas "file"
pub const BufferedCanvas = struct {
    ref: i32,
    writer: *std.Io.Writer,

    pub fn init(ref: i32) BufferedCanvas {
        ensureCanvasInitialized();
        return BufferedCanvas{ .ref = ref, .writer = canvas_writer };
    }

    pub fn fillRect(self: BufferedCanvas, x: f32, y: f32, w: f32, h: f32) !void {
        const header = CanvasCommandHeader{ .op = .fill_rect, .canvas_ref = self.ref };
        const params = RectParams{ .x = x, .y = y, .w = w, .h = h };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn clearRect(self: BufferedCanvas, x: f32, y: f32, w: f32, h: f32) !void {
        const header = CanvasCommandHeader{ .op = .clear_rect, .canvas_ref = self.ref };
        const params = RectParams{ .x = x, .y = y, .w = w, .h = h };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn setFillStyle(self: BufferedCanvas, r: u8, g: u8, b: u8, a: f32) !void {
        const header = CanvasCommandHeader{ .op = .set_fill_style, .canvas_ref = self.ref };
        const params = ColorParams{ .r = r, .g = g, .b = b, .a = a };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn setFillColor(self: BufferedCanvas, color: canvas.Color) !void {
        try self.setFillStyle(color.r, color.g, color.b, color.a);
    }

    pub fn save(self: BufferedCanvas) !void {
        const header = CanvasCommandHeader{ .op = .save, .canvas_ref = self.ref };
        try self.writer.writeStruct(header, .little);
    }

    pub fn restore(self: BufferedCanvas) !void {
        const header = CanvasCommandHeader{ .op = .restore, .canvas_ref = self.ref };
        try self.writer.writeStruct(header, .little);
    }

    pub fn translate(self: BufferedCanvas, x: f32, y: f32) !void {
        const header = CanvasCommandHeader{ .op = .translate, .canvas_ref = self.ref };
        const params = PointParams{ .x = x, .y = y };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn scale(self: BufferedCanvas, x: f32, y: f32) !void {
        const header = CanvasCommandHeader{ .op = .scale, .canvas_ref = self.ref };
        const params = PointParams{ .x = x, .y = y };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn beginPath(self: BufferedCanvas) !void {
        const header = CanvasCommandHeader{ .op = .begin_path, .canvas_ref = self.ref };
        try self.writer.writeStruct(header, .little);
    }

    pub fn moveTo(self: BufferedCanvas, x: f32, y: f32) !void {
        const header = CanvasCommandHeader{ .op = .move_to, .canvas_ref = self.ref };
        const params = PointParams{ .x = x, .y = y };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn lineTo(self: BufferedCanvas, x: f32, y: f32) !void {
        const header = CanvasCommandHeader{ .op = .line_to, .canvas_ref = self.ref };
        const params = PointParams{ .x = x, .y = y };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn arcTo(self: BufferedCanvas, x1: f32, y1: f32, x2: f32, y2: f32, radius: f32) !void {
        const header = CanvasCommandHeader{ .op = .arc_to, .canvas_ref = self.ref };
        const params = ArcParams{ .x1 = x1, .y1 = y1, .x2 = x2, .y2 = y2, .radius = radius };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn bezierCurveTo(self: BufferedCanvas, cp1x: f32, cp1y: f32, cp2x: f32, cp2y: f32, x: f32, y: f32) !void {
        const header = CanvasCommandHeader{ .op = .bezier_curve_to, .canvas_ref = self.ref };
        const params = BezierParams{ .cp1x = cp1x, .cp1y = cp1y, .cp2x = cp2x, .cp2y = cp2y, .x = x, .y = y };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn closePath(self: BufferedCanvas) !void {
        const header = CanvasCommandHeader{ .op = .close_path, .canvas_ref = self.ref };
        try self.writer.writeStruct(header, .little);
    }

    pub fn fill(self: BufferedCanvas) !void {
        const header = CanvasCommandHeader{ .op = .fill, .canvas_ref = self.ref };
        try self.writer.writeStruct(header, .little);
    }

    pub fn stroke(self: BufferedCanvas) !void {
        const header = CanvasCommandHeader{ .op = .stroke, .canvas_ref = self.ref };
        try self.writer.writeStruct(header, .little);
    }

    pub fn createLinearGradient(self: BufferedCanvas, x0: f32, y0: f32, x1: f32, y1: f32) !void {
        const header = CanvasCommandHeader{ .op = .create_linear_gradient, .canvas_ref = self.ref };
        const params = GradientParams{ .x0 = x0, .y0 = y0, .x1 = x1, .y1 = y1 };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn addColorStop(self: BufferedCanvas, position: f32, r: u8, g: u8, b: u8, a: f32) !void {
        const header = CanvasCommandHeader{ .op = .add_color_stop, .canvas_ref = self.ref };
        const params = ColorStopParams{ .position = position, .r = r, .g = g, .b = b, .a = a };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }

    pub fn setFillGradient(self: BufferedCanvas) !void {
        const header = CanvasCommandHeader{ .op = .set_fill_gradient, .canvas_ref = self.ref };
        try self.writer.writeStruct(header, .little);
    }

    pub fn setStrokeGradient(self: BufferedCanvas) !void {
        const header = CanvasCommandHeader{ .op = .set_stroke_gradient, .canvas_ref = self.ref };
        try self.writer.writeStruct(header, .little);
    }

    pub fn setLineWidth(self: BufferedCanvas, width: f32) !void {
        const header = CanvasCommandHeader{ .op = .set_line_width, .canvas_ref = self.ref };
        const params = packed struct { value: f32 }{ .value = width };

        try self.writer.writeStruct(header, .little);
        try self.writer.writeStruct(params, .little);
    }
};

// Export functions for spectrum.zig to use
pub export fn canvas_cmd_flush() void {
    ensureCanvasInitialized();
    canvas_writer.flush() catch {};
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
