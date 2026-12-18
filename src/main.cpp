#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickWindow>
#include "CatalogModel.h"

int main(int argc, char* argv[]) {
    QGuiApplication app(argc, argv);
    QQmlApplicationEngine engine;

    CatalogModel model;
    engine.rootContext()->setContextProperty("catalogModel", &model);
    engine.loadFromModule("SuperTV", "Main");
    if (engine.rootObjects().isEmpty())
        return -1;

    if (auto* win = qobject_cast<QQuickWindow*>(engine.rootObjects().first())) {
        model.setHostWindow(win->winId());
        QMetaObject::invokeMethod(&model, [&model]() {
            model.stopPlayer();
        }, Qt::QueuedConnection);
    }
    model.loadBootstrap();
    return app.exec();
}
