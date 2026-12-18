#include "CatalogModel.h"
#include <QCoreApplication>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <algorithm>
#include <cstdlib>

#ifdef _WIN32
#include <windows.h>
using MpvCreateFn = void* (*)();
using MpvInitFn = int (*)(void*);
using MpvSetOptFn = int (*)(void*, const char*, const char*);
using MpvSetPropFn = int (*)(void*, const char*, const char*);
using MpvGetPropFn = char* (*)(void*, const char*);
using MpvFreeFn = void (*)(void*);
using MpvCmdFn = int (*)(void*, const char**);
using MpvDestroyFn = void (*)(void*);
static MpvSetPropFn g_mpvSetProp = nullptr;
static MpvGetPropFn g_mpvGetProp = nullptr;
static MpvFreeFn g_mpvFree = nullptr;
static MpvCmdFn g_mpvCmd = nullptr;
static MpvDestroyFn g_mpvDestroy = nullptr;
#endif

CatalogModel::CatalogModel(QObject* parent) : QAbstractListModel(parent) {
    m_timer.setInterval(500);
    connect(&m_timer, &QTimer::timeout, this, &CatalogModel::pollStats);
}

CatalogModel::~CatalogModel() {
    m_timer.stop();
#ifdef _WIN32
    if (m_mpv && g_mpvDestroy) {
        g_mpvDestroy(m_mpv);
        m_mpv = nullptr;
    }
    if (m_videoHwnd) {
        DestroyWindow(reinterpret_cast<HWND>(m_videoHwnd));
        m_videoHwnd = 0;
    }
#endif
}

int CatalogModel::rowCount(const QModelIndex& parent) const {
    return parent.isValid() ? 0 : m_visible.size();
}

QVariant CatalogModel::data(const QModelIndex& index, int role) const {
    if (!index.isValid() || index.row() < 0 || index.row() >= m_visible.size())
        return {};
    const auto& it = m_visible[index.row()];
    switch (role) {
        case IdRole: return it.id;
        case TitleRole: return it.title;
        case PosterRole: return it.posterUrl;
        case YearRole: return it.year;
        case StreamRole: return it.streamUrl;
        default: return {};
    }
}

QHash<int, QByteArray> CatalogModel::roleNames() const {
    return {
        { IdRole, "itemId" },
        { TitleRole, "title" },
        { PosterRole, "posterUrl" },
        { YearRole, "year" },
        { StreamRole, "streamUrl" }
    };
}

void CatalogModel::setStatus(const QString& s) {
    if (m_statusText != s) {
        m_statusText = s;
        emit statusTextChanged();
    }
}

void CatalogModel::loadBootstrap() {
    setStatus("Descargando catálogo...");
    QNetworkRequest req(QUrl("https://supertv-v3-worker.supertv-jeremy.workers.dev/api/bootstrap"));
    req.setHeader(QNetworkRequest::UserAgentHeader, "VLC/3.0.20 LibVLC/3.0.20");
    auto* reply = m_net.get(req);
    connect(reply, &QNetworkReply::finished, this, [this, reply]() {
        reply->deleteLater();
        if (reply->error() != QNetworkReply::NoError) {
            setStatus("Error de red: " + reply->errorString());
            return;
        }
        const auto doc = QJsonDocument::fromJson(reply->readAll());
        const auto root = doc.object();
        m_movies.clear();
        m_series.clear();

        auto parseArr = [](const QJsonArray& arr, QVector<MediaEntry>& out) {
            for (const auto& v : arr) {
                const auto o = v.toObject();
                MediaEntry e;
                e.id = o["id"].toString();
                e.title = o["title"].toString();
                e.kind = o["kind"].toString("movie");
                e.posterUrl = o["poster_url"].toString();
                e.year = o["year"].toString();
                e.streamUrl = o["stream_url"].toString();
                e.isAnime = o["is_anime"].toBool(false);
                e.isKids = o["is_kids"].toBool(false);
                if (!e.id.isEmpty() && !e.title.isEmpty())
                    out.push_back(std::move(e));
            }
        };

        parseArr(root["movies"].toArray(), m_movies);
        parseArr(root["series"].toArray(), m_series);
        selectSection("featured", "Destacados");
    });
}

void CatalogModel::selectSection(const QString& section, const QString& label) {
    m_headerTitle = "Catálogo · " + label;
    emit headerTitleChanged();

    beginResetModel();
    m_visible.clear();
    auto appendIf = [&](const QVector<MediaEntry>& src, auto pred) {
        for (const auto& it : src) {
            if (pred(it)) {
                m_visible.push_back(it);
                if (m_visible.size() >= 60) break;
            }
        }
    };

    if (section == "movies") {
        appendIf(m_movies, [](const MediaEntry&) { return true; });
    } else if (section == "series") {
        appendIf(m_series, [](const MediaEntry&) { return true; });
    } else if (section == "anime") {
        appendIf(m_movies, [](const MediaEntry& e) { return e.isAnime; });
        if (m_visible.size() < 60)
            appendIf(m_series, [](const MediaEntry& e) { return e.isAnime; });
    } else if (section == "kids") {
        appendIf(m_movies, [](const MediaEntry& e) { return e.isKids; });
        if (m_visible.size() < 60)
            appendIf(m_series, [](const MediaEntry& e) { return e.isKids; });
    } else {
        appendIf(m_movies, [](const MediaEntry& e) { return !e.posterUrl.isEmpty(); });
    }
    endResetModel();

    setStatus(QString::number(m_visible.size()) + " títulos cargados en " + label + ".");
}

bool CatalogModel::ensureMpv() {
#ifdef _WIN32
    if (m_mpv) return true;
    const QStringList candidates = {
        QCoreApplication::applicationDirPath() + "/libmpv-2.dll",
        "C:/Users/Usuario/Desktop/SuperTV-Tauri-App/libmpv-2.dll"
    };
    QString found;
    for (const auto& p : candidates) {
        if (QFile::exists(p)) { found = p; break; }
    }
    if (found.isEmpty()) return false;

    if (!m_videoHwnd && m_hostWinId) {
        HWND parent = reinterpret_cast<HWND>(m_hostWinId);
        RECT rc{};
        GetClientRect(parent, &rc);
        POINT pt{ 0, 58 };
        ClientToScreen(parent, &pt);
        int vw = std::max(320L, rc.right - rc.left);
        int vh = std::max(200L, (rc.bottom - rc.top) - 148);
        HWND child = CreateWindowExW(
            WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            L"STATIC", L"",
            WS_POPUP | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
            pt.x, pt.y, vw, vh, parent, nullptr, GetModuleHandleW(nullptr), nullptr);
        m_videoHwnd = reinterpret_cast<quintptr>(child);
    }

    HMODULE lib = LoadLibraryW(reinterpret_cast<LPCWSTR>(found.utf16()));
    if (!lib) return false;
    m_mpvLib = lib;

    auto create = reinterpret_cast<MpvCreateFn>(GetProcAddress(lib, "mpv_create"));
    auto init = reinterpret_cast<MpvInitFn>(GetProcAddress(lib, "mpv_initialize"));
    auto setOpt = reinterpret_cast<MpvSetOptFn>(GetProcAddress(lib, "mpv_set_option_string"));
    g_mpvSetProp = reinterpret_cast<MpvSetPropFn>(GetProcAddress(lib, "mpv_set_property_string"));
    g_mpvGetProp = reinterpret_cast<MpvGetPropFn>(GetProcAddress(lib, "mpv_get_property_string"));
    g_mpvFree = reinterpret_cast<MpvFreeFn>(GetProcAddress(lib, "mpv_free"));
    g_mpvCmd = reinterpret_cast<MpvCmdFn>(GetProcAddress(lib, "mpv_command"));
    g_mpvDestroy = reinterpret_cast<MpvDestroyFn>(GetProcAddress(lib, "mpv_terminate_destroy"));
    if (!create || !init || !setOpt || !g_mpvCmd) return false;

    m_mpv = create();
    if (!m_mpv) return false;

    if (m_videoHwnd) {
        const QByteArray widStr = QByteArray::number(static_cast<qulonglong>(m_videoHwnd));
        setOpt(m_mpv, "wid", widStr.constData());
        setOpt(m_mpv, "osc", "no");
    } else {
        setOpt(m_mpv, "osc", "yes");
        setOpt(m_mpv, "force-window", "yes");
    }

    // Rust SuperTV GPU + fast-start + 600s readahead buffer tuning
    setOpt(m_mpv, "vo", "gpu");
    setOpt(m_mpv, "gpu-api", "d3d11");
    setOpt(m_mpv, "input-default-bindings", "yes");
    setOpt(m_mpv, "input-vo-keyboard", "yes");
    setOpt(m_mpv, "hwdec", "d3d11va,auto-safe");
    setOpt(m_mpv, "keep-open", "yes");
    setOpt(m_mpv, "cache", "yes");
    setOpt(m_mpv, "cache-secs", "600");
    setOpt(m_mpv, "demuxer-readahead-secs", "600");
    setOpt(m_mpv, "demuxer-max-bytes", "320MiB");
    setOpt(m_mpv, "demuxer-max-back-bytes", "96MiB");
    setOpt(m_mpv, "stream-buffer-size", "6MiB");
    setOpt(m_mpv, "cache-pause-wait", "1.5");
    setOpt(m_mpv, "demuxer-lavf-probesize", "524288");
    setOpt(m_mpv, "demuxer-lavf-analyzeduration", "0.8");
    return init(m_mpv) >= 0;
#else
    return false;
#endif
}

void CatalogModel::setVideoBounds(int x, int y, int w, int h, bool visible) {
#ifdef _WIN32
    if (!m_videoHwnd || !m_hostWinId) return;
    HWND hwnd = reinterpret_cast<HWND>(m_videoHwnd);
    HWND parent = reinterpret_cast<HWND>(m_hostWinId);
    if (visible && w > 0 && h > 0) {
        POINT pt { x, y };
        ClientToScreen(parent, &pt);
        SetWindowPos(hwnd, HWND_TOPMOST, pt.x, pt.y, w, h, SWP_SHOWWINDOW | SWP_NOACTIVATE);
    } else {
        ShowWindow(hwnd, SW_HIDE);
    }
#endif
}

bool CatalogModel::playStream(const QString& url, const QString& title) {
    if (url.isEmpty() || !ensureMpv()) return false;
#ifdef _WIN32
    if (m_videoHwnd) {
        ShowWindow(reinterpret_cast<HWND>(m_videoHwnd), SW_SHOW);
        UpdateWindow(reinterpret_cast<HWND>(m_videoHwnd));
    }
    const QByteArray u8 = url.toUtf8();
    const char* args[] = { "loadfile", u8.constData(), nullptr };
    setStatus("Reproduciendo " + title + "...");
    m_timer.start();
    return g_mpvCmd(m_mpv, args) >= 0;
#else
    return false;
#endif
}

void CatalogModel::togglePause() {
#ifdef _WIN32
    if (m_mpv && g_mpvCmd) {
        const char* args[] = { "cycle", "pause", nullptr };
        g_mpvCmd(m_mpv, args);
    }
#endif
}

void CatalogModel::stopPlayer() {
    m_timer.stop();
    setVideoBounds(0, 0, 0, 0, false);
#ifdef _WIN32
    if (m_mpv && g_mpvCmd) {
        const char* args[] = { "stop", nullptr };
        g_mpvCmd(m_mpv, args);
    }
#endif
}

void CatalogModel::seekRelative(double secs) {
#ifdef _WIN32
    if (m_mpv && g_mpvCmd) {
        const QByteArray s = QByteArray::number(secs);
        const char* args[] = { "seek", s.constData(), "relative", nullptr };
        g_mpvCmd(m_mpv, args);
    }
#endif
}

void CatalogModel::seekAbsolute(double secs) {
#ifdef _WIN32
    if (m_mpv && g_mpvCmd) {
        const QByteArray s = QByteArray::number(secs);
        const char* args[] = { "seek", s.constData(), "absolute", nullptr };
        g_mpvCmd(m_mpv, args);
    }
#endif
}

void CatalogModel::setVolume(double vol) {
#ifdef _WIN32
    if (m_mpv && g_mpvSetProp) {
        const QByteArray s = QByteArray::number(std::clamp(static_cast<int>(vol), 0, 100));
        g_mpvSetProp(m_mpv, "volume", s.constData());
    }
#endif
}

void CatalogModel::setSpeed(double speed) {
#ifdef _WIN32
    if (m_mpv && g_mpvSetProp) {
        const QByteArray s = QByteArray::number(speed, 'f', 2);
        g_mpvSetProp(m_mpv, "speed", s.constData());
    }
#endif
}

double CatalogModel::getMpvDouble(const char* prop) {
#ifdef _WIN32
    if (!m_mpv || !g_mpvGetProp || !g_mpvFree) return 0;
    char* val = g_mpvGetProp(m_mpv, prop);
    if (!val) return 0;
    double res = std::atof(val);
    g_mpvFree(val);
    return res;
#else
    return 0;
#endif
}

void CatalogModel::pollStats() {
    m_timePos = getMpvDouble("time-pos");
    m_duration = getMpvDouble("duration");
    m_bufferSecs = static_cast<int>(getMpvDouble("demuxer-cache-duration"));
    emit playerStatsChanged();
}

QString CatalogModel::formatTime(double secs) {
    if (secs <= 0) return "00:00";
    int total = static_cast<int>(secs);
    int h = total / 3600;
    int m = (total % 3600) / 60;
    int s = total % 60;
    if (h > 0)
        return QString("%1:%2:%3").arg(h).arg(m, 2, 10, QChar('0')).arg(s, 2, 10, QChar('0'));
    return QString("%1:%2").arg(m, 2, 10, QChar('0')).arg(s, 2, 10, QChar('0'));
}
