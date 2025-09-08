const std = @import("std");
const metapacket = @import("metapacket.zig");

pub const Vec2 = packed struct { x: i16, y: i16 };
pub const Rgb = [3]u8;
pub const Point = struct { x: i16, y: i16 };
pub const Color = struct { r: u8, g: u8, b: u8, a: f32 = 1.0 };

// Data-oriented canvas buffer with pools and indexed commands
pub const CanvasBuffer = struct {
    allocator: std.mem.Allocator,

    // Data pools - simple append-only arrays
    points: std.ArrayList(Vec2),
    rgbs: std.ArrayList(Rgb),

    // Commands as tagged union in MultiArrayList
    commands: std.MultiArrayList(Command),

    // Tagged union where each variant references pool indices
    pub const Command = union(enum(u16)) {
        // Drawing commands
        fill_rect: struct {
            p1: u16, // Index to first corner
            p2: u16, // Index to opposite corner
        },
        clear_rect: struct {
            p1: u16,
            p2: u16,
        },

        // Style commands
        set_fill_style: struct {
            rgb: u16, // Index into RGB pool
            alpha: u16, // Immediate value
        },
        set_stroke_style: struct {
            rgb: u16,
            alpha: u16,
        },
        set_line_width: struct {
            width: u16,
        },

        // Path commands
        begin_path: void,
        close_path: void,
        move_to: struct {
            point: u16, // Index into points pool
        },
        line_to: struct {
            point: u16,
        },
        arc_to: struct {
            p1: u16, // First control point
            p2: u16, // Second control point
            radius: u16, // Immediate value
        },
        bezier_curve_to: struct {
            cp1: u16, // Control point 1
            cp2: u16, // Control point 2
            end: u16, // End point
        },

        // Fill/stroke commands
        fill: void,
        stroke: void,

        // Transform commands
        save: void,
        restore: void,
        translate: struct {
            offset: u16, // Index to Vec2 offset
        },
        rotate: struct {
            angle: f32, // Immediate value
        },
        scale: struct {
            factors: u16, // Index to Vec2 scale factors
        },

        // Gradient commands
        create_linear_gradient: struct {
            p1: u16, // Start point
            p2: u16, // End point
        },
        add_color_stop: struct {
            position: u16,
            rgb: u16,
        },
        set_fill_gradient: void,
        set_stroke_gradient: void,
    };

    pub const CommandTag = std.meta.Tag(Command);

    pub fn init(allocator: std.mem.Allocator) CanvasBuffer {
        return .{
            .allocator = allocator,
            .points = std.ArrayList(Vec2){},
            .rgbs = std.ArrayList(Rgb){},
            .commands = std.MultiArrayList(Command){},
        };
    }

    pub fn deinit(self: *CanvasBuffer) void {
        self.points.deinit(self.allocator);
        self.rgbs.deinit(self.allocator);
        self.commands.deinit(self.allocator);
    }

    pub fn reset(self: *CanvasBuffer) void {
        self.points.clearRetainingCapacity();
        self.rgbs.clearRetainingCapacity();
        self.commands.shrinkRetainingCapacity(0);
    }

    // Pool management
    pub fn addPoint(self: *CanvasBuffer, x: i16, y: i16) !u16 {
        const idx = self.points.items.len;
        try self.points.append(self.allocator, .{ .x = x, .y = y });
        return @intCast(idx);
    }

    pub fn addRgb(self: *CanvasBuffer, r: u8, g: u8, b: u8) !u16 {
        const idx = self.rgbs.items.len;
        try self.rgbs.append(self.allocator, .{ r, g, b });
        return @intCast(idx);
    }

    // Command addition - single unified API
    pub fn add(self: *CanvasBuffer, cmd: Command) !void {
        try self.commands.append(self.allocator, cmd);
    }

    // Convenience methods for common operations
    pub fn fillRect(self: *CanvasBuffer, x1: i16, y1: i16, x2: i16, y2: i16) !void {
        const p1 = try self.addPoint(x1, y1);
        const p2 = try self.addPoint(x2, y2);
        try self.add(.{ .fill_rect = .{ .p1 = p1, .p2 = p2 } });
    }

    pub fn setFillStyle(self: *CanvasBuffer, r: u8, g: u8, b: u8, alpha: f32) !void {
        const rgb = try self.addRgb(r, g, b);
        try self.add(.{ .set_fill_style = .{ .rgb = rgb, .alpha = @floatCast(alpha) } });
    }

    pub fn moveTo(self: *CanvasBuffer, x: i16, y: i16) !void {
        const p = try self.addPoint(x, y);
        try self.add(.{ .move_to = .{ .point = p } });
    }

    pub fn lineTo(self: *CanvasBuffer, x: i16, y: i16) !void {
        const p = try self.addPoint(x, y);
        try self.add(.{ .line_to = .{ .point = p } });
    }

    // Serialization - one beautiful generic call!
    pub fn serialize(self: *const CanvasBuffer, writer: *std.Io.Writer) !void {
        const slice = self.commands.slice();

        comptime {
            if (@bitSizeOf(CommandTag) != 16) {
                @compileError("Command union tag type must be u16");
            }
        }

        // Generic metapacket writer handles everything!
        try metapacket.writeMetapacket(writer, .{
            self.points.items,
            self.rgbs.items,
            slice.items(.tags),
            slice.items(.data),
        });
    }

    // Statistics for debugging
    pub fn stats(self: *const CanvasBuffer) void {
        std.debug.print("CanvasBuffer stats:\n", .{});
        std.debug.print("  Points: {} ({} bytes)\n", .{
            self.points.items.len,
            self.points.items.len * @sizeOf(Vec2),
        });
        std.debug.print("  RGBs: {} ({} bytes)\n", .{
            self.rgbs.items.len,
            self.rgbs.items.len * 3,
        });
        std.debug.print("  Commands: {}\n", .{self.commands.len});

        // Count command types
        const tags = self.commands.items(.tags);
        var counts = std.mem.zeroes([std.meta.fields(CommandTag).len]u32);
        for (tags) |tag| {
            counts[@intFromEnum(tag)] += 1;
        }

        std.debug.print("  Command breakdown:\n", .{});
        inline for (std.meta.fields(CommandTag), 0..) |field, i| {
            if (counts[i] > 0) {
                std.debug.print("    {s}: {}\n", .{ field.name, counts[i] });
            }
        }
    }
};

// Buffered canvas that accumulates commands in CanvasBuffer
pub const BufferedCanvas = struct {
    ref: i32,
    buffer: *CanvasBuffer,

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

    pub fn setFillColor(self: BufferedCanvas, color: Color) !void {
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

var global_buffer: CanvasBuffer = undefined;
var global_allocator: std.mem.Allocator = undefined;

const CANVAS_FD = 3;

var canvas_file: std.fs.File = undefined;
var canvas_writer_buffer: [8192]u8 = undefined;
var canvas_file_writer: std.fs.File.Writer = undefined;
var canvas_writer: *std.Io.Writer = undefined;
var canvas_initialized = false;

fn ensureCanvasInitialized() void {
    if (!canvas_initialized) {
        global_allocator = std.heap.page_allocator;
        global_buffer = CanvasBuffer.init(global_allocator);

        canvas_file = std.fs.File{ .handle = CANVAS_FD };
        canvas_file_writer = canvas_file.writer(&canvas_writer_buffer);
        canvas_writer = &canvas_file_writer.interface;

        canvas_initialized = true;
    }
}

pub export fn canvas_cmd_flush() void {
    ensureCanvasInitialized();
    global_buffer.serialize(canvas_writer) catch {};
    canvas_writer.flush() catch {};
    global_buffer.reset();
}

pub export fn canvas_cmd_reset() void {
    ensureCanvasInitialized();
    canvas_writer.flush() catch {};
}

pub export fn canvas_cmd_buffer_size() usize {
    ensureCanvasInitialized();
    return canvas_writer.buffered().len;
}

pub fn getBufferedCanvas(ref: i32) BufferedCanvas {
    return BufferedCanvas.init(ref);
}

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
