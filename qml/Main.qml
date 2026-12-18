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

    property bool playerOpen: false
    property string currentTitle: ""
    property double playSpeed: 1.0
    property bool syncingSlider: false

    function syncVideoRect() {
        var dpr = Screen.devicePixelRatio || 1.0
        if (playerOpen) {
            catalogModel.setVideoBounds(0, Math.round(58 * dpr), Math.round(win.width * dpr), Math.round(Math.max(100, win.height - 148) * dpr), true)
        } else {
            catalogModel.setVideoBounds(0, 0, 0, 0, false)
        }
    }

    onXChanged: syncVideoRect()
    onYChanged: syncVideoRect()
    onWidthChanged: syncVideoRect()
    onHeightChanged: syncVideoRect()

    // Catalog View
    RowLayout {
        anchors.fill: parent
        visible: !win.playerOpen
        spacing: 0

        Rectangle {
            Layout.preferredWidth: 220
            Layout.fillHeight: true
            color: "#111622"

            ColumnLayout {
                anchors.fill: parent
                anchors.margins: 18
                spacing: 10

                Text { text: "SUPER TV"; color: "#38BDF8"; font.pixelSize: 22; font.bold: true }
                Text { text: "C++ / QML · Qt 6"; color: "#9CA3AF"; font.pixelSize: 12; Layout.bottomMargin: 14 }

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

        ColumnLayout {
            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.margins: 24
            spacing: 16

            Text { text: catalogModel.headerTitle; color: "#F3F4F6"; font.pixelSize: 22; font.bold: true }

            GridView {
                Layout.fillWidth: true
                Layout.fillHeight: true
                clip: true
                cellWidth: 175
                cellHeight: 275
                model: catalogModel

                delegate: Rectangle {
                    width: 160; height: 260; radius: 10
                    color: "#151B28"; border.color: "#243044"; border.width: 1

                    ColumnLayout {
                        anchors.fill: parent; anchors.margins: 8; spacing: 6
                        Rectangle {
                            Layout.fillWidth: true; Layout.preferredHeight: 196; radius: 6; color: "#1F2937"; clip: true
                            Image { anchors.fill: parent; source: posterUrl; fillMode: Image.PreserveAspectCrop; asynchronous: true }
                        }
                        Text { Layout.fillWidth: true; text: title; color: "#F3F4F6"; font.pixelSize: 13; font.bold: true; elide: Text.ElideRight }
                        Text { text: year; color: "#9CA3AF"; font.pixelSize: 11 }
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: {
                            win.currentTitle = title
                            win.playerOpen = true
                            win.syncVideoRect()
                            catalogModel.playStream(streamUrl, title)
                        }
                    }
                }
            }
        }
    }

    // Embedded Player View (Super TV Rust style)
    Item {
        anchors.fill: parent
        visible: win.playerOpen

        // Top Bar
        Rectangle {
            anchors.top: parent.top; anchors.left: parent.left; anchors.right: parent.right
            height: 58; color: "#0B0E14"

            RowLayout {
                anchors.fill: parent; anchors.leftMargin: 18; anchors.rightMargin: 18; spacing: 14

                Button {
                    text: "←"
                    implicitWidth: 36; implicitHeight: 36
                    background: Rectangle { color: parent.hovered ? "#1E293B" : "transparent"; radius: 8 }
                    contentItem: Text { text: "←"; color: "#F8FAFC"; font.pixelSize: 18; horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter }
                    onClicked: {
                        catalogModel.stopPlayer()
                        win.playerOpen = false
                        win.syncVideoRect()
                    }
                }

                ColumnLayout {
                    spacing: 1
                    Text { text: win.currentTitle; color: "#FFFFFF"; font.pixelSize: 16; font.bold: true }
                    Text { text: "Super TV"; color: "#9CA3AF"; font.pixelSize: 11 }
                }

                Item { Layout.fillWidth: true }

                Rectangle {
                    radius: 14; color: "#1A22C55E"; border.color: "#22C55E"; border.width: 1
                    implicitWidth: badgeTxt.implicitWidth + 20; implicitHeight: 28
                    Text {
                        id: badgeTxt
                        anchors.centerIn: parent
                        text: "⚡ libmpv GPU · Buffer +" + catalogModel.bufferSecs + "s"
                        color: "#4ADE80"; font.pixelSize: 12; font.bold: true
                    }
                }

                Button {
                    text: "⛶"
                    implicitWidth: 36; implicitHeight: 36
                    background: Rectangle { color: parent.hovered ? "#1E293B" : "transparent"; radius: 8 }
                    contentItem: Text { text: "⛶"; color: "#E2E8F0"; font.pixelSize: 16; horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter }
                    onClicked: win.visibility = (win.visibility === Window.FullScreen ? Window.Windowed : Window.FullScreen)
                }
            }
        }

        // Bottom Bar
        Rectangle {
            anchors.bottom: parent.bottom; anchors.left: parent.left; anchors.right: parent.right
            height: 90; color: "#0B0E14"

            ColumnLayout {
                anchors.fill: parent; anchors.leftMargin: 20; anchors.rightMargin: 20; anchors.topMargin: 8; anchors.bottomMargin: 10; spacing: 6

                RowLayout {
                    Layout.fillWidth: true; spacing: 10
                    Text { text: catalogModel.timePosText; color: "#CBD5E1"; font.pixelSize: 11 }
                    Slider {
                        id: seekSlider
                        Layout.fillWidth: true
                        from: 0
                        to: Math.max(1, catalogModel.duration)
                        value: catalogModel.timePos
                        onMoved: catalogModel.seekAbsolute(value)
                    }
                    Text { text: catalogModel.durationText; color: "#CBD5E1"; font.pixelSize: 11 }
                }

                RowLayout {
                    Layout.fillWidth: true; spacing: 10
                    Rectangle {
                        width: 36; height: 36; radius: 18
                        color: playMa.containsMouse ? "#E2E8F0" : "#FFFFFF"
                        Text { anchors.centerIn: parent; text: "▶"; color: "#0B0E14"; font.pixelSize: 14; font.bold: true }
                        MouseArea { id: playMa; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: catalogModel.togglePause() }
                    }
                    Button {
                        implicitWidth: 52; implicitHeight: 32
                        background: Rectangle { color: parent.hovered ? "#1E293B" : "transparent"; radius: 6 }
                        contentItem: Text { text: "↺ 10s"; color: "#E2E8F0"; font.pixelSize: 12; horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter }
                        onClicked: catalogModel.seekRelative(-10)
                    }
                    Button {
                        implicitWidth: 52; implicitHeight: 32
                        background: Rectangle { color: parent.hovered ? "#1E293B" : "transparent"; radius: 6 }
                        contentItem: Text { text: "10s ↻"; color: "#E2E8F0"; font.pixelSize: 12; horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter }
                        onClicked: catalogModel.seekRelative(10)
                    }
                    Text { text: "Vol"; color: "#9CA3AF"; font.pixelSize: 12 }
                    Slider {
                        Layout.preferredWidth: 90
                        from: 0; to: 100; value: 100
                        onMoved: catalogModel.setVolume(value)
                    }
                    Item { Layout.fillWidth: true }
                    Button {
                        implicitWidth: 48; implicitHeight: 32
                        background: Rectangle { color: parent.hovered ? "#1E293B" : "transparent"; radius: 6 }
                        contentItem: Text { text: win.playSpeed + "x"; color: "#E2E8F0"; font.pixelSize: 12; horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter }
                        onClicked: {
                            win.playSpeed = (win.playSpeed === 1.0 ? 1.25 : win.playSpeed === 1.25 ? 1.5 : win.playSpeed === 1.5 ? 2.0 : 1.0)
                            catalogModel.setSpeed(win.playSpeed)
                        }
                    }
                    Button {
                        implicitWidth: 80; implicitHeight: 32
                        background: Rectangle { color: parent.hovered ? "#334155" : "#1E293B"; radius: 6 }
                        contentItem: Text { text: "Detener"; color: "#F8FAFC"; font.pixelSize: 12; horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter }
                        onClicked: {
                            catalogModel.stopPlayer()
                            win.playerOpen = false
                            win.syncVideoRect()
                        }
                    }
                }
            }
        }
    }
}
