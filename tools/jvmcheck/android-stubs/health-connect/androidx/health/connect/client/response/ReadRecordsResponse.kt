package androidx.health.connect.client.response

import androidx.health.connect.client.records.Record

public class ReadRecordsResponse<T : Record> internal constructor(public val records: List<T>, public val pageToken: String?)
