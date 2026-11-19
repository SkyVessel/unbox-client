package dev.unbox.unpvp;

/** Shared palettes from the 26.3 handoff; preferences remain personal. */
final class SolidTheme {
    static int index(){return UiState.number("ui.theme",1,0,2)==2?2:1;}
    static String scene(String page){return (index()==2?"yellow-":"red-")+page;}
    static int background(){return 0xff222226;}
    static int panel(){return 0x3526262a;}
    static int text(){return 0xffeef2f4;}
    static int muted(){return 0xff9da8b1;}
    static int accent(){return 0xff86aaff;}
    static int card(int i){return 0x993b3b40;}
    static int input(){return 0x993b3b40;}
    static float opacity(){return UiState.number("ui.opacity",100,0,100)/100f;}
    static boolean reduced(){return UiState.flag("ui.reducedMotion",false);}
    static void select(int i){UiState.set("ui.theme",UiState.clamp(i,1,2));UiState.save();}
}
