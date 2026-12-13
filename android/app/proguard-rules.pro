# JNI entry points are looked up by name from MMailsServer.
-keep class app.mmails.server.MMailsServer { *; }
-keepclasseswithmembernames class * { native <methods>; }

# Google Play services auth
-keep class com.google.android.gms.auth.** { *; }
-keep class com.google.android.gms.common.** { *; }
-dontwarn com.google.android.gms.**
