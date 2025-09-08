const std = @import("std");

pub fn build(b: *std.Build) void {
    // Create WASM module
    const wasm_module = b.createModule(.{
        .root_source_file = b.path("src/spectrum.zig"),
        .target = b.resolveTargetQuery(.{
            .cpu_arch = .wasm32,
            .os_tag = .wasi,
            .ofmt = .wasm,
        }),
        .optimize = .Debug,
    });

    // Create the WASM executable
    const wasm_exe = b.addExecutable(.{
        .name = "spectrum",
        .root_module = wasm_module,
    });

    const wasm_lib = b.addLibrary(.{
        .name = "libspectrum",
        .root_module = wasm_module,
    });

    // Disable entry point since we're building a library
    //wasm_exe.entry = .disabled;

    // Export all the functions we need
    wasm_module.export_symbol_names = &[_][]const u8{
        "_initialize",
        "spectrum_init",
        "spectrum_set_canvas_size",
        "spectrum_version",
        "spectrum_draw_arc_simple_f32",
        "spectrum_input_ptr_f32",
    };

    wasm_exe.rdynamic = true;
    wasm_lib.wasi_exec_model = .reactor;
    wasm_exe.wasi_exec_model = .reactor;
    // wasm_exe.entry = .disabled;

    // Install the WASM artifact
    const install_wasm = b.addInstallArtifact(wasm_exe, .{});
    const install_libwasm = b.addInstallArtifact(wasm_lib, .{});
    b.getInstallStep().dependOn(&install_wasm.step);
    b.getInstallStep().dependOn(&install_libwasm.step);

    const copy_wasm = b.addSystemCommand(&.{ "openssl", "enc", "-base64", "-A", "-in" });
    copy_wasm.addArtifactArg(wasm_exe);
    copy_wasm.addArg("-out");
    copy_wasm.setStdIn(.none);

    const wasmb64 = copy_wasm.addOutputFileArg("spectrum.wasm.base64");
    const install_wasmb64 = b.addInstallFile(wasmb64, "bin/spectrum.wasm.base64");

    const bun_build = b.addSystemCommand(&.{ "bun", "run", "build.js" });
    bun_build.step.dependOn(&install_wasmb64.step);

    b.getInstallStep().dependOn(&install_wasmb64.step);
    b.getInstallStep().dependOn(&install_wasm.step);
    b.getInstallStep().dependOn(&bun_build.step);

    const wasm_step = b.step("wasm", "Build only the WASM module");
    wasm_step.dependOn(&install_wasm.step);
    wasm_step.dependOn(&install_wasmb64.step);

    const bundle_step = b.step("bundle", "Build the browser bundle with Bun");
    bundle_step.dependOn(&bun_build.step);

    // Dev server step
    const dev_step = b.step("dev", "Start development server");
    const bun_dev = b.addSystemCommand(&.{ "bun", "index.html", "--watch" });
    bun_dev.step.dependOn(&copy_wasm.step);
    dev_step.dependOn(&bun_dev.step);
}
