plugins {
    id("com.android.application") version "9.5.1" apply false
    id("org.jetbrains.kotlin.jvm") version "2.4.21" apply false // the Kotlin version the app is built with
}

// Build output lives outside the project, so synced folders do not disturb it.
subprojects { layout.buildDirectory.set(file("${System.getProperty("user.home")}/.gradle-project-cache/jobarr-build/${project.name}")) }
