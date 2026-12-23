# Keep Capacitor plugin classes and @PluginMethod entrypoints invoked via reflection.
-keep class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public *;
}

# Keep LifeBack native Android components referenced from AndroidManifest.xml and WorkManager.
-keep class com.gainingourlifeback.app.LifebackWidgetProvider { *; }
-keep class com.gainingourlifeback.app.BootReceiver { *; }
-keep class com.gainingourlifeback.app.FocusGuardService { *; }
-keep class com.gainingourlifeback.app.PauseActivity { *; }
-keep class com.gainingourlifeback.app.BreathingRingView { *; }
-keep class com.gainingourlifeback.app.ScreenTimeWorker { *; }

-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
