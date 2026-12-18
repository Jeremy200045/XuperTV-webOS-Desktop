#include "CatalogModel.h"
#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QNetworkRequest>

#ifdef _WIN32
#include <windows.h>
using MpvCreateFn = void* (*)();
using MpvInitFn = int (*)(void*);
using MpvSetOptFn = int (*)(void*, const char*, const char*);
using MpvCmdFn = int (*)(void*, const char**);
using MpvDestroyFn = void (*)(void*);
static MpvCmdFn g_mpvCmd = nullptr;
static MpvDestroyFn g_mpvDestroy = nullptr;
#endif

CatalogModel::CatalogModel(QObject* parent) : QAbstractListModel(parent) {}

CatalogModel::~CatalogModel() {
#ifdef _WIN32
    if (m_mpv && g_mpvDestroy) {
        g_mpvDestroy(m_mpv);
        m_mpv = nullptr;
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

    HMODULE lib = LoadLibraryW(reinterpret_cast<LPCWSTR>(found.utf16()));
    if (!lib) return false;
    m_mpvLib = lib;

    auto create = reinterpret_cast<MpvCreateFn>(GetProcAddress(lib, "mpv_create"));
    auto init = reinterpret_cast<MpvInitFn>(GetProcAddress(lib, "mpv_initialize"));
    auto setOpt = reinterpret_cast<MpvSetOptFn>(GetProcAddress(lib, "mpv_set_option_string"));
    g_mpvCmd = reinterpret_cast<MpvCmdFn>(GetProcAddress(lib, "mpv_command"));
    g_mpvDestroy = reinterpret_cast<MpvDestroyFn>(GetProcAddress(lib, "mpv_terminate_destroy"));
    if (!create || !init || !setOpt || !g_mpvCmd) return false;

    m_mpv = create();
    if (!m_mpv) return false;
    setOpt(m_mpv, "osc", "yes");
    setOpt(m_mpv, "input-default-bindings", "yes");
    setOpt(m_mpv, "input-vo-keyboard", "yes");
    setOpt(m_mpv, "hwdec", "auto-safe");
    setOpt(m_mpv, "force-window", "yes");
    setOpt(m_mpv, "title", "Super TV — C++ / QML");
    return init(m_mpv) >= 0;
#else
    return false;
#endif
}

bool CatalogModel::playStream(const QString& url, const QString& title) {
    if (url.isEmpty() || !ensureMpv()) return false;
#ifdef _WIN32
    const QByteArray u8 = url.toUtf8();
    const char* args[] = { "loadfile", u8.constData(), nullptr };
    setStatus("Reproduciendo " + title + "...");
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
#ifdef _WIN32
    if (m_mpv && g_mpvCmd) {
        const char* args[] = { "stop", nullptr };
        g_mpvCmd(m_mpv, args);
    }
#endif
}
