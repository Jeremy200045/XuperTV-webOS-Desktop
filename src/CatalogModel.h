#pragma once
#include <QAbstractListModel>
#include <QNetworkAccessManager>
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

    Q_INVOKABLE void loadBootstrap();
    Q_INVOKABLE void selectSection(const QString& section, const QString& label);
    Q_INVOKABLE bool playStream(const QString& url, const QString& title);
    Q_INVOKABLE void togglePause();
    Q_INVOKABLE void stopPlayer();

signals:
    void statusTextChanged();
    void headerTitleChanged();

private:
    void setStatus(const QString& s);
    bool ensureMpv();

    QNetworkAccessManager m_net;
    QVector<MediaEntry> m_movies;
    QVector<MediaEntry> m_series;
    QVector<MediaEntry> m_visible;
    QString m_statusText = "Conectando al catálogo...";
    QString m_headerTitle = "Catálogo · Destacados";

    void* m_mpv = nullptr;
    void* m_mpvLib = nullptr;
};
