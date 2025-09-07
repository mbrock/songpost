const std = @import("std");

// Generic metapacket serialization - takes a tuple of slices and writes them
// with length prefixes and a metaslice header
pub fn writeMetapacket(writer: *std.Io.Writer, slices: anytype) !void {
    const SlicesType = @TypeOf(slices);
    const slices_info = @typeInfo(SlicesType);

    // Ensure we have a tuple/struct
    comptime {
        if (slices_info != .@"struct") {
            @compileError("writeMetapacket expects a tuple or struct of slices");
        }
    }

    const fields = slices_info.@"struct".fields;

    // Write metaslice header: number of slices
    try writer.writeInt(u32, fields.len, .little);

    // Write each slice with its length prefix
    inline for (fields) |field| {
        const slice = @field(slices, field.name);
        const SliceType = @TypeOf(slice);
        const slice_info = @typeInfo(SliceType);

        // Ensure this field is a slice
        comptime {
            if (slice_info != .pointer or slice_info.pointer.size != .slice) {
                @compileError("All fields must be slices");
            }
        }

        const ElemType = slice_info.pointer.child;

        // Write slice length in bytes
        const byte_len = slice.len * @sizeOf(ElemType);
        try writer.writeInt(u32, @intCast(byte_len), .little);

        // Write slice data with proper endianness
        const padding = (4 - (byte_len % 4)) % 4;
        try writer.writeSliceEndian(ElemType, slice, .little);

        //var stderrbuf: [64]u8 = undefined;

        std.debug.print("\nsplatting {d} padding bytes; {d} elem type\n", .{
            padding, @sizeOf(
                ElemType,
            ),
        });
        try writer.splatByteAll(0, padding);
    }
}

// Convenience function for common canvas buffer case
pub fn writeCanvasMetapacket(
    writer: *std.Io.Writer,
    points: []const Vec2,
    rgbs: []const Rgb,
    tags: []const u8,
    data: anytype,
) !void {
    try writeMetapacket(writer, .{
        points,
        rgbs,
        tags,
        data,
    });
}

// Type definitions for testing
const Vec2 = packed struct { x: i16, y: i16 };
const Rgb = [3]u8;

// Test the generic function
test "writeMetapacket" {
    var buffer: [1024]u8 = undefined;
    var stream = std.io.fixedBufferStream(&buffer);
    const writer = &stream.writer().interface;

    // Create test data
    const points = [_]Vec2{
        .{ .x = 10, .y = 20 },
        .{ .x = 30, .y = 40 },
    };
    const colors = [_]Rgb{
        .{ 255, 0, 0 },
        .{ 0, 255, 0 },
    };
    const tags = [_]u8{ 1, 2, 3, 4 };

    // Write metapacket with a tuple of slices
    try writeMetapacket(writer, .{
        points[0..],
        colors[0..],
        tags[0..],
    });

    // Verify the output
    const written = stream.getWritten();
    const view = std.mem.bytesAsSlice(u32, written[0..16]);

    try std.testing.expectEqual(@as(u32, 3), view[0]); // 3 slices
    try std.testing.expectEqual(@as(u32, 8), view[1]); // points: 2 * 4 bytes
    try std.testing.expectEqual(@as(u32, 6), view[2]); // colors: 2 * 3 bytes
    try std.testing.expectEqual(@as(u32, 4), view[3]); // tags: 4 * 1 byte
}

// Usage example (commented out to avoid dependency)
// pub fn exampleUsage(buffer: *CanvasBuffer, writer: *std.Io.Writer) !void {
//     const slice = buffer.commands.slice();
//
//     // One beautiful call!
//     try writeMetapacket(writer, .{
//         buffer.points.items,
//         buffer.rgbs.items,
//         slice.items(.tags),
//         slice.items(.data),
//     });
// }
