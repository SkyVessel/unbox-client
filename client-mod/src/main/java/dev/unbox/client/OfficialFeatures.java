package dev.unbox.client;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/** Read once per game process. Removing a feature never changes its saved settings. */
public final class OfficialFeatures {
    private static final Set<String> REMOVED = Collections.unmodifiableSet(new HashSet<>(
        Arrays.asList(System.getProperty("unbox.removedFeatures", "").split(","))));

    private OfficialFeatures() {}

    public static boolean removed(String id) {
        return !id.isEmpty() && REMOVED.contains(id.toLowerCase(Locale.ROOT));
    }

    public static List<String> visibleIds(List<String> ids) {
        return ids.stream().filter(id -> !removed(id)).collect(Collectors.toList());
    }
}
