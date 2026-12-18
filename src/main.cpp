#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include "CatalogModel.h"

int main(int argc, char* argv[]) {
    QGuiApplication app(argc, argv);
    QQmlApplicationEngine engine;

    CatalogModel model;
    engine.rootContext()->setContextProperty("catalogModel", &model);
    engine.loadFromModule("SuperTV", "Main");
    if (engine.rootObjects().isEmpty())
        return -1;

    model.loadBootstrap();
    return app.exec();
}
