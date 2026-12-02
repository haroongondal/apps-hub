// JVM-only check of an Expo module's pure Kotlin (no Android SDK in this container).
plugins { kotlin("jvm") version "2.1.20" }
repositories { mavenCentral() }
val moduleDir = file(providers.gradleProperty("module").get())
val listFile = providers.gradleProperty("lists").get()
dependencies {
  implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.1")
  implementation("org.json:json:20240303")
  testImplementation("junit:junit:4.13.2")
}
kotlin { jvmToolchain(21) }
sourceSets {
  main { kotlin.setSrcDirs(listOf("$listFile.srcmain")); resources.setSrcDirs(listOf(moduleDir.resolve("src/main/resources"))) }
  test { kotlin.setSrcDirs(listOf("$listFile.srctest")); resources.setSrcDirs(listOf(moduleDir.resolve("src/test/resources"))) }
}
// Mirror the module's own `systemProperty 'name', file('path')` test settings (fixture and source dirs).
val moduleProps: Map<String, String> = moduleDir.resolve("build.gradle").takeIf { it.exists() }?.readText()?.let { t ->
  Regex("""systemProperty\s+['"]([\w.]+)['"]\s*,\s*file\(['"]([^'"]+)['"]\)""").findAll(t)
    .associate { it.groupValues[1] to moduleDir.resolve(it.groupValues[2]).canonicalPath }
} ?: emptyMap()
tasks.test { workingDir = moduleDir; moduleProps.forEach { (k, v) -> systemProperty(k, v) }; testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.SHORT } }
