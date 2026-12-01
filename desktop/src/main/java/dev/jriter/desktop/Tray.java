package dev.jriter.desktop;

import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Path;

/** The tray icon: Open library, Check now, Pause, Open log, Quit. */
public final class Tray {
    static Image icon() {
        BufferedImage img = new BufferedImage(32, 32, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setColor(new Color(0x1d1d24)); g.fillRoundRect(1, 1, 30, 30, 10, 10);
        g.setColor(new Color(0xf2c14e)); g.setFont(new Font("SansSerif", Font.BOLD, 20)); g.drawString("J", 10, 23);
        g.dispose();
        return img;
    }

    /** Starts the watcher and the window's endpoint, and the tray icon if there is a tray.
     *  Returns the endpoint, or null if it could not start. */
    public static Bridge run(Config cfg, Log log) {
        boolean hasTray = SystemTray.isSupported();
        if (!hasTray) System.err.println("No system tray here; watching without one.");
        TrayIcon[] tray = new TrayIcon[1];
        MenuItem pause = new MenuItem("Pause");
        Desk[] self = new Desk[1];
        Desk desk = new Desk(Config::load, log, (kind, text) -> {
            if (tray[0] != null) tray[0].setToolTip(("JR!TER: " + text).substring(0, Math.min(63, ("JR!TER: " + text).length())));
        }, () -> pause.setLabel(self[0].paused() ? "Resume" : "Pause"));
        self[0] = desk;
        Watcher w = desk.watcher();
        Bridge bridge = null;
        try {
            bridge = new Bridge(Config::load, desk).start();
            bridge.writeInfo(Bridge.infoPath());
        } catch (IOException e) { System.err.println("The window's endpoint did not start: " + e); }
        final Bridge b = bridge;
        if (hasTray) {
            PopupMenu menu = new PopupMenu();
            tray[0] = new TrayIcon(icon(), "JR!TER", menu);
            tray[0].setImageAutoSize(true);
            item(menu, "Open library", () -> Windows.openWindow(b != null ? b.windowUrl() : Config.load().server()));
            item(menu, "Check now", w::checkNow);
            pause.addActionListener(e -> { w.pause(!w.paused()); pause.setLabel(w.paused() ? "Resume" : "Pause"); });
            menu.add(pause);
            item(menu, "Open log", desk::openLog);
            menu.addSeparator();
            item(menu, "Quit", () -> { w.quit(); if (b != null) b.stop(); SystemTray.getSystemTray().remove(tray[0]); System.exit(0); });
            try { SystemTray.getSystemTray().add(tray[0]); } catch (AWTException e) { System.err.println(e); }
        }
        desk.start();
        return bridge;
    }

    private static void item(PopupMenu m, String label, Runnable r) {
        MenuItem i = new MenuItem(label);
        i.addActionListener(e -> r.run());
        m.add(i);
    }
}
