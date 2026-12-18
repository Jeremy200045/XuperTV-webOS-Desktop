#pragma once
#include <QAbstractListModel>
#include <QNetworkAccessManager>
#include <QTimer>
#include <QVector>
#include <QString>

struct MediaEntry {
    QString id;
    QString title;
    QString kind;
    QString posterUrl;
    QString year;
    QString streamUrl;
    bool isAnime = false;
    bool isKids = false;
};

class CatalogModel : public QAbstractListModel {
    Q_OBJECT
    Q_PROPERTY(QString statusText READ statusText NOTIFY statusTextChanged)
    Q_PROPERTY(QString headerTitle READ headerTitle NOTIFY headerTitleChanged)
    Q_PROPERTY(double timePos READ timePos NOTIFY playerStatsChanged)
    Q_PROPERTY(double duration READ duration NOTIFY playerStatsChanged)
    Q_PROPERTY(int bufferSecs READ bufferSecs NOTIFY playerStatsChanged)
    Q_PROPERTY(QString timePosText READ timePosText NOTIFY playerStatsChanged)
    Q_PROPERTY(QString durationText READ durationText NOTIFY playerStatsChanged)

public:
    enum Roles {
        IdRole = Qt::UserRole + 1,
        TitleRole,
        PosterRole,
        YearRole,
        StreamRole
    };

    explicit CatalogModel(QObject* parent = nullptr);
    ~CatalogModel() override;

    int rowCount(const QModelIndex& parent = QModelIndex()) const override;
    QVariant data(const QModelIndex& index, int role = Qt::DisplayRole) const override;
    QHash<int, QByteArray> roleNames() const override;

    QString statusText() const { return m_statusText; }
    QString headerTitle() const { return m_headerTitle; }
    double timePos() const { return m_timePos; }
    double duration() const { return m_duration; }
    int bufferSecs() const { return m_bufferSecs; }
    QString timePosText() const { return formatTime(m_timePos); }
    QString durationText() const { return formatTime(m_duration); }

    void setHostWindow(quintptr winId) { m_hostWinId = winId; }

    Q_INVOKABLE void loadBootstrap();
    Q_INVOKABLE void selectSection(const QString& section, const QString& label);
    Q_INVOKABLE bool playStream(const QString& url, const QString& title);
    Q_INVOKABLE void setVideoBounds(int x, int y, int w, int h, bool visible);
    Q_INVOKABLE void togglePause();
    Q_INVOKABLE void stopPlayer();
    Q_INVOKABLE void seekRelative(double secs);
    Q_INVOKABLE void seekAbsolute(double secs);
    Q_INVOKABLE void setVolume(double vol);
    Q_INVOKABLE void setSpeed(double speed);

signals:
    void statusTextChanged();
    void headerTitleChanged();
    void playerStatsChanged();

private:
    void setStatus(const QString& s);
    bool ensureMpv();
    void pollStats();
    double getMpvDouble(const char* prop);
    static QString formatTime(double secs);

    QNetworkAccessManager m_net;
    QTimer m_timer;
    QVector<MediaEntry> m_movies;
    QVector<MediaEntry> m_series;
    QVector<MediaEntry> m_visible;
    QString m_statusText = "Conectando al catálogo...";
    QString m_headerTitle = "Catálogo · Destacados";

    quintptr m_hostWinId = 0;
    quintptr m_videoHwnd = 0;
    void* m_mpv = nullptr;
    void* m_mpvLib = nullptr;
    double m_timePos = 0;
    double m_duration = 0;
    int m_bufferSecs = 0;
};
