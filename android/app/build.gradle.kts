import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The Google web client ID is deployment configuration, not a secret. It is read
// from local.properties (not committed) or from the environment so the APK never
// ships an OAuth client ID that belongs to someone else.
val localProperties = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
val googleWebClientId: String =
    (localProperties.getProperty("mmails.googleWebClientId")
        ?: System.getenv("MMAILS_GOOGLE_WEB_CLIENT_ID")
        ?: project.findProperty("mmails.googleWebClientId") as String?
        ?: "").trim()

android {
    namespace = "app.mmails"
    compileSdk = 36

    defaultConfig {
        applicationId = "app.mmails"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"

        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$googleWebClientId\"")
        buildConfigField("int", "LOCAL_SERVER_PORT", "4000")

        ndk {
            // 64-bit devices plus the x86_64 emulator. armeabi-v7a is added by
            // the Rust build script when that target compiles.
            abiFilters += listOf("arm64-v8a", "x86_64")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
            applicationIdSuffix = ""
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    // The bundled frontend is produced by `npm run build` in client/dist and
    // copied into assets/web before assembly.
    sourceSets["main"].assets.srcDirs("src/main/assets")

    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
        resources.excludes += setOf("META-INF/*.kotlin_module", "META-INF/LICENSE*")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    // Native Google sign-in. No client secret is embedded: installed apps use
    // PKCE-style authorization through Play services.
    implementation("com.google.android.gms:play-services-auth:21.2.0")
}
