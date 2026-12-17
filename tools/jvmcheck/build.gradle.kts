// JVM-only check of an Expo module's pure Kotlin (no Android SDK in this container).
plugins { kotlin("jvm") version "2.1.20" }
repositories { mavenCentral() }
val moduleDir = file(providers.gradleProperty("module").get())
val listFile = providers.gradleProperty("lists").get()
dependencies {
  implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.1")
  implementation("org.json:json:20240303")
  // Libraries some modules use in pure code (all on Maven Central): Strongroom crypto and QR, coroutines, Inflow mail.
  implementation("org.bouncycastle:bcprov-jdk18on:1.86")
  implementation("com.google.zxing:core:3.5.3")
  implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.7.3")
  implementation("org.eclipse.angus:angus-mail:2.0.3")
  // The HTTP client AI hub and Deputy ship (their own version), for the transport tests that talk to a local socket.
  implementation("com.squareup.okhttp3:okhttp:4.9.2")
  testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.7.3")
  testImplementation("junit:junit:4.13.2")
  // Real SQLite for the SQL tests (Inflow's filters run as text against it): test runtime only, never on an app's build.
  // The tests reach it through java.sql.DriverManager, so on the Mac, where the driver is absent, they use the sqlite3 command line instead.
  testRuntimeOnly("org.xerial:sqlite-jdbc:3.46.1.3")
}
kotlin { jvmToolchain(21) }
// A module that uses our own ai-hub-client also compiles that client's pure core sources.
val repoRoot = generateSequence(moduleDir) { it.parentFile }.firstOrNull { it.resolve("pnpm-workspace.yaml").exists() }
val extraMain = listOfNotNull(
  repoRoot?.resolve("packages/ai-hub-client/android/src/main/java/expo/modules/aihubclient/core")
    ?.takeIf { it.exists() && moduleDir.resolve("build.gradle").readText().contains("':ai-hub-client'") }
).map { it.path }
// Android and androidx stand-ins (stubs/, Java, signatures only) are their own source set: on the classpath of the module's
// code and tests, never part of the module's compiled files.
val stubsDir = providers.gradleProperty("stubs").orNull
sourceSets {
  val stubs by creating { java.setSrcDirs(listOfNotNull(stubsDir)); resources.setSrcDirs(emptyList<String>()) }
  main {
    kotlin.setSrcDirs(listOf("$listFile.srcmain") + extraMain); resources.setSrcDirs(listOf(moduleDir.resolve("src/main/resources")))
    compileClasspath += stubs.output; runtimeClasspath += stubs.output
  }
  test {
    kotlin.setSrcDirs(listOf("$listFile.srctest")); resources.setSrcDirs(listOf(moduleDir.resolve("src/test/resources")))
    compileClasspath += stubs.output; runtimeClasspath += stubs.output
  }
}
// Mirror the module's own `systemProperty 'name', file('path')` test settings (fixture and source dirs).
val moduleProps: Map<String, String> = moduleDir.resolve("build.gradle").takeIf { it.exists() }?.readText()?.let { t ->
  Regex("""systemProperty\s+['"]([\w.]+)['"]\s*,\s*file\(['"]([^'"]+)['"]\)""").findAll(t)
    .associate { it.groupValues[1] to moduleDir.resolve(it.groupValues[2]).canonicalPath }
} ?: emptyMap()
tasks.test { workingDir = moduleDir; moduleProps.forEach { (k, v) -> systemProperty(k, v) }; systemProperty("jvmcheck.stubLog", "$listFile.stubcalls"); testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.SHORT } }
