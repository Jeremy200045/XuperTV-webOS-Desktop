cmake_minimum_required(VERSION 3.21)
project(SuperTVQt VERSION 1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 REQUIRED COMPONENTS Quick Network)
qt_policy(SET QTP0001 NEW)

qt_add_executable(SuperTV.Qt
    src/main.cpp
    src/CatalogModel.h
    src/CatalogModel.cpp
)

qt_add_qml_module(SuperTV.Qt
    URI SuperTV
    VERSION 1.0
    QML_FILES qml/Main.qml
)

set_target_properties(SuperTV.Qt PROPERTIES
    WIN32_EXECUTABLE TRUE
)

target_link_libraries(SuperTV.Qt PRIVATE Qt6::Quick Qt6::Network)
