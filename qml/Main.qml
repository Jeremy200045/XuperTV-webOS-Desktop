import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ApplicationWindow {
    id: win
    visible: true
    width: 1320
    height: 820
    title: "Super TV — C++ / QML (Qt 6)"
    color: "#0B0E14"

    RowLayout {
        anchors.fill: parent
        spacing: 0

        // Sidebar
        Rectangle {
            Layout.preferredWidth: 220
            Layout.fillHeight: true
            color: "#111622"

            ColumnLayout {
                anchors.fill: parent
                anchors.margins: 18
                spacing: 10

                Text {
                    text: "SUPER TV"
                    color: "#38BDF8"
                    font.pixelSize: 22
                    font.bold: true
                }
                Text {
                    text: "C++ / QML · Qt 6"
                    color: "#9CA3AF"
                    font.pixelSize: 12
                    Layout.bottomMargin: 14
                }

                Repeater {
                    model: [
                        { key: "featured", label: "Destacados" },
                        { key: "movies", label: "Películas" },
                        { key: "series", label: "Series" },
                        { key: "anime", label: "Anime" },
                        { key: "kids", label: "Kids" }
                    ]
                    delegate: Button {
                        Layout.fillWidth: true
                        text: modelData.label
                        onClicked: catalogModel.selectSection(modelData.key, modelData.label)
                    }
                }

                Text {
                    text: catalogModel.statusText
                    color: "#9CA3AF"
                    font.pixelSize: 12
                    wrapMode: Text.WordWrap
                    Layout.fillWidth: true
                    Layout.topMargin: 20
                }

                Item { Layout.fillHeight: true }
            }
        }

        // Catalog Grid
        ColumnLayout {
            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.margins: 24
            spacing: 16

            Text {
                text: catalogModel.headerTitle
                color: "#F3F4F6"
                font.pixelSize: 22
                font.bold: true
            }

            GridView {
                Layout.fillWidth: true
                Layout.fillHeight: true
                clip: true
                cellWidth: 175
                cellHeight: 275
                model: catalogModel

                delegate: Rectangle {
                    width: 160
                    height: 260
                    radius: 10
                    color: "#151B28"
                    border.color: "#243044"
                    border.width: 1

                    ColumnLayout {
                        anchors.fill: parent
                        anchors.margins: 8
                        spacing: 6

                        Rectangle {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 196
                            radius: 6
                            color: "#1F2937"
                            clip: true

                            Image {
                                anchors.fill: parent
                                source: posterUrl
                                fillMode: Image.PreserveAspectCrop
                                asynchronous: true
                            }
                        }

                        Text {
                            Layout.fillWidth: true
                            text: title
                            color: "#F3F4F6"
                            font.pixelSize: 13
                            font.bold: true
                            elide: Text.ElideRight
                        }

                        Text {
                            text: year
                            color: "#9CA3AF"
                            font.pixelSize: 11
                        }
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: catalogModel.playStream(streamUrl, title)
                    }
                }
            }
        }
    }
}
