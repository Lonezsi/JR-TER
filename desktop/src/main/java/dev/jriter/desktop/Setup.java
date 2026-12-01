package dev.jriter.desktop;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.stream.Stream;

/**
 * The first-run welcome: where FL Studio projects and one-shots live, and what to do with them.
 * Pure logic (no dialogs, no network) so it can be tested; the bridge and the window call it.
 */
public final class Setup {
    private Setup() { }

    /** watch: new renders go to the Inbox. demand: only when asked. leave: untouched. */
    public static final Set<String> FL_MODES = Set.of("watch", "demand", "leave");
    /** copy: the window copies new sounds into My one-shots. link: the DAW reads them from this PC, nothing is
     *  uploaded. leave: untouched. */
    public static final Set<String> SAMPLES_MODES = Set.of("copy", "link", "leave");

    /** Whether the one-shots folder is listed and served to the window (/samples, /samples/file). */
    public static boolean readable(String mode) { return mode.equals("copy") || mode.equals("link"); }
    static final Set<String> SOUND_EXT = Set.of(".wav", ".mp3", ".ogg", ".opus", ".flac", ".m4a", ".aiff", ".aif");
    /** The library's own cap per one-shot (SamplesController.MOST). */
    static final long MOST_BYTES = 50L * 1024 * 1024;
    static final int MOST_SOUNDS = 5000;
    static final int FOLDER = 240;

    public record Sound(String rel, String folder, String name, long size) { }

    private static Optional<Path> firstDir(Path... candidates) {
        for (Path p : candidates) if (p != null && Files.isDirectory(p)) return Optional.of(p);
        return Optional.empty();
    }

    public static Optional<Path> guessFlProjects(Path home) {
        return firstDir(
                home.resolve("Documents/Image-Line/FL Studio/Projects"),
                home.resolve("OneDrive/Documents/Image-Line/FL Studio/Projects"));
    }

    /** FL's packs: next to the installed program, else under Documents. */
    public static Optional<Path> guessPacks(Path home, Optional<Path> flExe) {
        Path beside = flExe.map(Path::getParent).map(d -> d.resolve("Data/Patches/Packs")).orElse(null);
        return firstDir(beside,
                home.resolve("Documents/Image-Line/FL Studio/Packs"),
                home.resolve("Documents/Image-Line/Data/FL Studio/Packs"));
    }

    private static String dirOrError(String text, String what, StringBuilder out) {
        if (text == null || text.isBlank()) { out.setLength(0); return ""; }
        Path d;
        try { d = Path.of(text.strip()).toAbsolutePath().normalize(); }
        catch (RuntimeException e) { out.setLength(0); out.append(what).append(" is not a folder path"); return null; }
        if (!Files.isDirectory(d)) { out.setLength(0); out.append(what).append(" is not a folder that exists"); return null; }
        out.setLength(0);
        return d.toString();
    }

    /** Checks and stores the answers in the config (the caller saves). Null on success, else a plain sentence. */
    public static String apply(Config c, String flPath, String flMode, String samplesPath, String samplesMode) {
        if (!FL_MODES.contains(flMode)) return "Pick watch, on demand or leave alone for the FL projects";
        if (!SAMPLES_MODES.contains(samplesMode)) return "Pick copy, link or leave alone for the one-shots";
        StringBuilder err = new StringBuilder();
        String fl = dirOrError(flPath, "The FL projects folder", err);
        if (fl == null) return err.toString();
        String smp = dirOrError(samplesPath, "The one-shots folder", err);
        if (smp == null) return err.toString();
        String before = c.flProjects();
        if (!before.isEmpty()) c.removeFolder(before);
        if (flMode.equals("watch") && !fl.isEmpty() && !c.folders().contains(fl)) c.addFolder(fl);
        c.set("fl_projects", fl).set("fl_mode", flMode).set("samples_dir", smp).set("samples_mode", samplesMode);
        c.setBool("welcomed", true);
        return null;
    }

    private static boolean isSound(Path p) {
        String n = p.getFileName().toString().toLowerCase();
        int dot = n.lastIndexOf('.');
        return dot >= 0 && SOUND_EXT.contains(n.substring(dot));
    }

    private static String cut(String s, int most) { return s.length() > most ? s.substring(0, most) : s; }

    /** Sounds under root, sorted, at most MOST_SOUNDS. The one-shot folder is "<root name> / sub / dir". */
    public static List<Sound> sounds(Path root) {
        List<Sound> out = new ArrayList<>();
        if (!Files.isDirectory(root)) return out;
        Path base = root.toAbsolutePath().normalize();
        String top = base.getFileName() == null ? "" : base.getFileName().toString();
        List<Path> found = new ArrayList<>();
        try {
            Files.walkFileTree(base, new SimpleFileVisitor<>() {
                @Override public FileVisitResult preVisitDirectory(Path dir, java.nio.file.attribute.BasicFileAttributes a) {
                    if (found.size() >= MOST_SOUNDS) return FileVisitResult.TERMINATE;
                    return !dir.equals(base) && dir.getFileName().toString().startsWith(".")
                            ? FileVisitResult.SKIP_SUBTREE : FileVisitResult.CONTINUE;
                }
                @Override public FileVisitResult visitFile(Path file, java.nio.file.attribute.BasicFileAttributes a) {
                    if (found.size() < MOST_SOUNDS && a.isRegularFile() && isSound(file) && a.size() > 0 && a.size() <= MOST_BYTES) found.add(file);
                    return FileVisitResult.CONTINUE;
                }
                @Override public FileVisitResult visitFileFailed(Path file, IOException e) { return FileVisitResult.CONTINUE; }
            });
        } catch (IOException ignored) { }
        Collections.sort(found);
        for (Path f : found) {
            Path rel = base.relativize(f);
            List<String> parts = new ArrayList<>();
            if (!top.isEmpty()) parts.add(top);
            for (int i = 0; i < rel.getNameCount() - 1; i++) parts.add(rel.getName(i).toString());
            String name = f.getFileName().toString();
            long size;
            try { size = Files.size(f); } catch (IOException e) { continue; }
            out.add(new Sound(rel.toString().replace('\\', '/'), cut(String.join(" / ", parts), FOLDER), name, size));
        }
        return out;
    }

    /** The file a page asked for by its path under root. Empty for anything that leaves root or isn't a sound. */
    public static Optional<Path> resolve(Path root, String rel) {
        if (rel == null || rel.isBlank() || rel.contains("\0")) return Optional.empty();
        try {
            Path base = root.toAbsolutePath().normalize();
            Path p = base.resolve(rel).normalize();
            if (!p.startsWith(base) || p.equals(base)) return Optional.empty();
            if (!Files.isRegularFile(p) || !isSound(p) || Files.size(p) > MOST_BYTES) return Optional.empty();
            for (Path seg : base.relativize(p)) if (seg.toString().startsWith(".")) return Optional.empty();
            return Optional.of(p);
        } catch (IOException | RuntimeException e) { return Optional.empty(); }
    }
}
