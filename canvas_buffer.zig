const std = @import("std");
const metapacket = @import("metapacket.zig");

// Basic types for pools
pub const Vec2 = packed struct {
    x: i16,
    y: i16,
};

pub const Rgb = [3]u8;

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
            if (@bitSizeOf(@typeInfo(Command).@"union".tag_type.?) != 16) {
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
        var counts = std.mem.zeroes([std.meta.fields(std.meta.Tag(Command)).len]u32);
        for (tags) |tag| {
            counts[@intFromEnum(tag)] += 1;
        }

        std.debug.print("  Command breakdown:\n", .{});
        inline for (std.meta.fields(std.meta.Tag(Command)), 0..) |field, i| {
            if (counts[i] > 0) {
                std.debug.print("    {s}: {}\n", .{ field.name, counts[i] });
            }
        }
    }
};
