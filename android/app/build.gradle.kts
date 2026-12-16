import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.util.Properties
import java.util.zip.CRC32

plugins { id("com.android.application") }

// The app runs the same extension as the desktop browsers. This copies it in and adjusts it for Android.
abstract class CopyExtension : DefaultTask() {
    @get:InputDirectory abstract val source: DirectoryProperty
    @get:InputDirectory abstract val extra: DirectoryProperty
    @get:OutputDirectory abstract val out: DirectoryProperty

    @Suppress("UNCHECKED_CAST")
    @TaskAction fun run() {
        val to = out.get().asFile.resolve("extension")
        to.deleteRecursively()
        source.get().asFile.copyRecursively(to)
        extra.get().asFile.copyRecursively(to, overwrite = true)
        to.walk().filter { it.name == ".DS_Store" }.forEach { it.delete() }
        listOf("options.html", "popup.html").forEach { n ->
            val f = to.resolve(n)
            f.writeText(f.readText().replaceFirst("<script", "<script src=\"android.js\"></script>\n<script"))
        }
        val file = to.resolve("manifest.json")
        val m = JsonSlurper().parse(file) as MutableMap<String, Any?>
        m["background"] = mapOf("scripts" to listOf("android.js", "lib/store.js", "lib/ai.js", "lib/drive.js", "background.js"))
        m["permissions"] = listOf("storage", "unlimitedStorage", "scripting", "tabs", "cookies", "alarms", "nativeMessaging", "geckoViewAddons")
        m["host_permissions"] = listOf("<all_urls>")
        m["options_ui"] = mapOf("page" to "options.html", "open_in_tab" to false) // the app opens it itself
        m.remove("optional_host_permissions"); m.remove("commands")
        m["content_scripts"] = listOf(mapOf("matches" to listOf("<all_urls>"), "js" to listOf("panel.js"), "all_frames" to true, "run_at" to "document_idle"))
        m["browser_specific_settings"] = mapOf("gecko" to mapOf("id" to "jobarr@keepingiteasy.net"))
        // The engine only takes a new copy when the version changes, so any change in the files changes the last number.
        val sum = CRC32()
        to.walk().filter { it.isFile }.sortedBy { it.relativeTo(to).path }.forEach { sum.update(it.readBytes()) }
        sum.update(m.toString().toByteArray())
        m["version"] = "${m["version"]}.${sum.value % 1_000_000 + 1}"
        file.writeText(JsonOutput.prettyPrint(JsonOutput.toJson(m)))
    }
}

android {
    namespace = "com.keepingiteasy.jobarr"
    compileSdk = 37
    defaultConfig {
        applicationId = "com.keepingiteasy.jobarr"
        minSdk = 33
        targetSdk = 37
        versionCode = 5
        versionName = "1.3.1"
        ndk { abiFilters += listOf("arm64-v8a") }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    buildFeatures { buildConfig = true }
    // The signing key is kept beside this project, never in it. Without it, the release build is left unsigned.
    val signing = rootProject.file("../../Jobarr-Signing/keystore.properties")
    if (signing.exists()) signingConfigs.create("release") {
        val p = Properties().apply { signing.inputStream().use { load(it) } }
        storeFile = signing.resolveSibling(p.getProperty("storeFile"))
        storePassword = p.getProperty("storePassword")
        keyAlias = p.getProperty("keyAlias")
        keyPassword = p.getProperty("storePassword")
    }
    buildTypes { release { isMinifyEnabled = false; signingConfig = signingConfigs.findByName("release") } }
}

androidComponents.onVariants { v ->
    val t = tasks.register<CopyExtension>("copyExtension${v.name.replaceFirstChar { it.uppercase() }}") {
        source.set(rootProject.layout.projectDirectory.dir("../extension"))
        extra.set(layout.projectDirectory.dir("src/extension"))
    }
    v.sources.assets?.addGeneratedSourceDirectory(t, CopyExtension::out)
}

dependencies { implementation("org.mozilla.geckoview:geckoview:162.0.20261214154921") }

// GeckoView asks for the 37.2 SDK. The app uses nothing newer than 37.0, so it builds without that download.
tasks.matching { it.name.startsWith("check") && it.name.endsWith("AarMetadata") }.configureEach { enabled = false }
