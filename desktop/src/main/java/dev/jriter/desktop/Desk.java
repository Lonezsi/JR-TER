package dev.jriter.desktop;

import java.awt.GraphicsEnvironment;
import java.io.File;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.file.Path;
import java.util.List;
import java.util.function.BiConsumer;
import java.util.function.Supplier;
import javax.swing.JFileChooser;
import javax.swing.JFrame;
import javax.swing.SwingUtilities;
import javax.swing.filechooser.FileNameExtensionFilter;

/** The real thing behind the window's buttons: the watcher, the pickers, the log, start at logon. */
public final class Desk implements Bridge.Actions {
    private final Supplier<Config> cfg;
    private final Log log;
    private final Watcher watcher;
    private final Runnable changed;
    private volatile String[] last;

    /** also: hears every watcher message (the tray tooltip). changed: the tray menu needs a redraw. */
    public Desk(Supplier<Config> cfg, Log log, BiConsumer<String, String> also, Runnable changed) {
        this.cfg = cfg;
        this.log = log;
        this.changed = changed;
        this.watcher = new Watcher(log, (kind, text) -> {
            last = new String[] { kind, text, String.valueOf(System.currentTimeMillis()) };
            also.accept(kind, text);
        });
    }

    public Watcher watcher() { return watcher; }
    public void start() { watcher.start(); }

    @Override public void check() { watcher.checkNow(); }
    @Override public void pause(boolean on) { watcher.pause(on); }
    @Override public boolean paused() { return watcher.paused(); }
    @Override public String[] last() { return last; }
    @Override public void trayChanged() { changed.run(); }
    @Override public void openLog() {
        try { java.awt.Desktop.getDesktop().open(log.file().toFile()); } catch (IOException | RuntimeException ignored) { }
    }
    @Override public void logon(boolean on) { Windows.autostart(on, Windows.cliExe().resolveSibling("JRITER.exe")); }
    @Override public boolean logonOn() { return Windows.autostartOn(); }
    @Override public int run(List<String> args, PrintStream out) { return Main.run(args.toArray(new String[0]), out); }
    @Override public List<Path> vsts() { return VstHost.installed(VstFolders.defaults(cfg.get())); }

    private static boolean lookSet;

    /** Where a picker opens: what is saved, else what we guessed. */
    private Path startFor(String kind) {
        Config c = cfg.get();
        Path home = Path.of(System.getProperty("user.home"));
        String saved = kind.equals("samples-folder") ? c.samplesDir() : c.flProjects();
        if (!saved.isEmpty() && java.nio.file.Files.isDirectory(Path.of(saved))) return Path.of(saved);
        var guess = kind.equals("samples-folder") ? Setup.guessPacks(home, FlRender.find(c.flPath())) : Setup.guessFlProjects(home);
        return guess.orElse(null);
    }

    @Override public String pick(String kind) {
        if (GraphicsEnvironment.isHeadless()) return null;
        String[] chosen = new String[1];
        Path start = kind.equals("fl-folder") || kind.equals("samples-folder") || kind.equals("flp") ? startFor(kind.equals("flp") ? "fl-folder" : kind) : null;
        try {
            SwingUtilities.invokeAndWait(() -> {
                // An invisible always-on-top owner brings the dialog in front of the browser window.
                JFrame owner = new JFrame();
                owner.setUndecorated(true);
                owner.setAlwaysOnTop(true);
                owner.setLocationRelativeTo(null);
                owner.setVisible(true);
                if (!lookSet) {
                    lookSet = true;
                    try { javax.swing.UIManager.setLookAndFeel(javax.swing.UIManager.getSystemLookAndFeelClassName()); } catch (Exception ignored) { }
                }
                JFileChooser c = new JFileChooser(start == null ? null : start.toFile());
                switch (kind) {
                    case "fl-folder" -> { c.setFileSelectionMode(JFileChooser.DIRECTORIES_ONLY); c.setDialogTitle("Where do your FL Studio projects live?"); }
                    case "samples-folder" -> { c.setFileSelectionMode(JFileChooser.DIRECTORIES_ONLY); c.setDialogTitle("Where do your one-shots and samples live?"); }
                    case "folder" -> { c.setFileSelectionMode(JFileChooser.DIRECTORIES_ONLY); c.setDialogTitle("Watch a folder"); }
                    case "flp" -> { c.setFileFilter(new FileNameExtensionFilter("FL Studio projects (*.flp)", "flp")); c.setDialogTitle("Choose an FL Studio project"); }
                    default -> { c.setFileFilter(new FileNameExtensionFilter("MIDI or audio (*.mid, *.wav)", "mid", "midi", "wav")); c.setDialogTitle("Choose a MIDI or wav file"); }
                }
                if (c.showOpenDialog(owner) == JFileChooser.APPROVE_OPTION) {
                    File f = c.getSelectedFile();
                    if (f != null) chosen[0] = f.getAbsolutePath();
                }
                owner.dispose();
            });
        } catch (Exception e) { return null; }
        return chosen[0];
    }
}
