using System.Globalization;
using System.Runtime.InteropServices;

namespace SuperTV.Avalonia.Services;

public sealed class MpvPlayer : IDisposable
{
    private nint _lib;
    private nint _mpv;

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate nint MpvCreateFn();
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int MpvInitializeFn(nint ctx);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int MpvSetOptionStringFn(nint ctx, [MarshalAs(UnmanagedType.LPUTF8Str)] string name, [MarshalAs(UnmanagedType.LPUTF8Str)] string data);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int MpvSetPropertyStringFn(nint ctx, [MarshalAs(UnmanagedType.LPUTF8Str)] string name, [MarshalAs(UnmanagedType.LPUTF8Str)] string data);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate nint MpvGetPropertyStringFn(nint ctx, [MarshalAs(UnmanagedType.LPUTF8Str)] string name);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate void MpvFreeFn(nint data);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int MpvCommandFn(nint ctx, nint[] args);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate void MpvTerminateDestroyFn(nint ctx);

    private MpvSetPropertyStringFn? _setProp;
    private MpvGetPropertyStringFn? _getProp;
    private MpvFreeFn? _free;
    private MpvCommandFn? _command;
    private MpvTerminateDestroyFn? _destroy;

    public bool EnsureInit(nint wid = 0)
    {
        if (_mpv != 0) return true;
        var dllPath = FindLibmpv();
        if (dllPath == null) return false;

        _lib = NativeLibrary.Load(dllPath);
        var create = Marshal.GetDelegateForFunctionPointer<MpvCreateFn>(NativeLibrary.GetExport(_lib, "mpv_create"));
        var init = Marshal.GetDelegateForFunctionPointer<MpvInitializeFn>(NativeLibrary.GetExport(_lib, "mpv_initialize"));
        var setOpt = Marshal.GetDelegateForFunctionPointer<MpvSetOptionStringFn>(NativeLibrary.GetExport(_lib, "mpv_set_option_string"));
        _setProp = Marshal.GetDelegateForFunctionPointer<MpvSetPropertyStringFn>(NativeLibrary.GetExport(_lib, "mpv_set_property_string"));
        _getProp = Marshal.GetDelegateForFunctionPointer<MpvGetPropertyStringFn>(NativeLibrary.GetExport(_lib, "mpv_get_property_string"));
        _free = Marshal.GetDelegateForFunctionPointer<MpvFreeFn>(NativeLibrary.GetExport(_lib, "mpv_free"));
        _command = Marshal.GetDelegateForFunctionPointer<MpvCommandFn>(NativeLibrary.GetExport(_lib, "mpv_command"));
        _destroy = Marshal.GetDelegateForFunctionPointer<MpvTerminateDestroyFn>(NativeLibrary.GetExport(_lib, "mpv_terminate_destroy"));

        _mpv = create();
        if (_mpv == 0) return false;

        if (wid != 0)
        {
            setOpt(_mpv, "wid", wid.ToString());
            setOpt(_mpv, "osc", "no");
        }
        else
        {
            setOpt(_mpv, "osc", "yes");
            setOpt(_mpv, "force-window", "yes");
        }

        // Rust SuperTV GPU + fast-start + 600s readahead buffer tuning
        setOpt(_mpv, "input-default-bindings", "yes");
        setOpt(_mpv, "input-vo-keyboard", "yes");
        setOpt(_mpv, "hwdec", "d3d11va,auto-safe");
        setOpt(_mpv, "keep-open", "yes");
        setOpt(_mpv, "cache", "yes");
        setOpt(_mpv, "cache-secs", "600");
        setOpt(_mpv, "demuxer-readahead-secs", "600");
        setOpt(_mpv, "demuxer-max-bytes", "320MiB");
        setOpt(_mpv, "demuxer-max-back-bytes", "96MiB");
        setOpt(_mpv, "stream-buffer-size", "6MiB");
        setOpt(_mpv, "cache-pause-wait", "1.5");
        setOpt(_mpv, "demuxer-lavf-probesize", "524288");
        setOpt(_mpv, "demuxer-lavf-analyzeduration", "0.8");
        return init(_mpv) >= 0;
    }

    public bool Play(string url, string title, nint wid = 0)
    {
        if (!EnsureInit(wid) || _command == null) return false;
        return RunCommand("loadfile", url);
    }

    public void TogglePause() => RunCommand("cycle", "pause");
    public void Stop() => RunCommand("stop");
    public void SeekRelative(double secs) => RunCommand("seek", secs.ToString(CultureInfo.InvariantCulture), "relative");
    public void SeekAbsolute(double secs) => RunCommand("seek", secs.ToString(CultureInfo.InvariantCulture), "absolute");

    public void SetVolume(double vol)
    {
        if (_mpv != 0 && _setProp != null)
            _setProp(_mpv, "volume", ((int)Math.Clamp(vol, 0, 100)).ToString());
    }

    public void SetSpeed(double speed)
    {
        if (_mpv != 0 && _setProp != null)
            _setProp(_mpv, "speed", speed.ToString("0.##", CultureInfo.InvariantCulture));
    }

    public double GetDouble(string prop)
    {
        if (_mpv == 0 || _getProp == null || _free == null) return 0;
        var ptr = _getProp(_mpv, prop);
        if (ptr == 0) return 0;
        try
        {
            var s = Marshal.PtrToStringUTF8(ptr);
            return double.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out var v) ? v : 0;
        }
        finally
        {
            _free(ptr);
        }
    }

    private bool RunCommand(params string[] args)
    {
        if (_mpv == 0 || _command == null) return false;
        var ptrs = new nint[args.Length + 1];
        for (var i = 0; i < args.Length; i++)
            ptrs[i] = Marshal.StringToCoTaskMemUTF8(args[i]);
        try
        {
            return _command(_mpv, ptrs) >= 0;
        }
        finally
        {
            for (var i = 0; i < args.Length; i++)
                Marshal.FreeCoTaskMem(ptrs[i]);
        }
    }

    private static string? FindLibmpv()
    {
        var candidates = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "libmpv-2.dll"),
            @"C:\Users\Usuario\Desktop\SuperTV-Tauri-App\libmpv-2.dll",
            @"C:\Users\Usuario\Desktop\SuperTV-Tauri\src-tauri\libmpv-2.dll",
        };
        return candidates.FirstOrDefault(File.Exists);
    }

    public void Dispose()
    {
        if (_mpv != 0 && _destroy != null)
        {
            _destroy(_mpv);
            _mpv = 0;
        }
    }
}
