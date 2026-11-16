package dev.unbox.client;
final class ClassicIcons {
    static String iconFor(String id){return switch(id){
        case "crosshairaddons","combat-hitboxes","betterhitreg","hitcolor"->"crosshair";
        case "shieldfixes","shieldreturn","bettertotemcounter"->"armor";
        case "statuseffecttimer","daytime"->"fullbright";
        case "naturalmotionblur","lookbehind"->"freelook";
        case "bactromod"->"fullbright";
        case "eatingpack","shulkerboxtooltip","appleskin","elytraswapperplus"->"inventory";
        case "handtweaks","viewmodel"->"move";
        case "elytrapitch"->"coordinates";default->id;
    };}
}
