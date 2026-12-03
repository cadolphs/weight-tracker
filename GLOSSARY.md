# Weight Tracker

A tracker for one person: one weight per day, a smoothed trend over the whole record, and a quick read on which way it is going. The record lives with the person, on their device and in storage they own; nothing the tracker's makers operate holds it.

## Language

**Entry**:
One weight for one calendar day. Re-saving a day replaces its entry; an entry is never deleted.
_Avoid_: reading, measurement, log

**Record**:
Every entry the tracker holds, oldest to newest. Never windowed. Where a replica exists, the record is what the working copy and the replica agree on after a sync.
_Avoid_: history, dataset

**Working copy**:
The record as the device in hand holds it. Always readable and writable, with or without a connection.
_Avoid_: cache, local store, offline copy

**Replica**:
A copy of the record kept in storage the person owns and chose, kept in step with the working copy by syncing. Optional; a person without one has only their working copy.
_Avoid_: backend, backup, cloud, server

**Sync**:
Reconciling the working copy and the replica into one record: day by day, the later save wins; events are combined. Never discards an entry.
_Avoid_: upload, push, pull, merge (as a user-facing word)

**Trend**:
The smoothed series over the record, one value per calendar day from the first entry day to the last. Derived on every read, never stored.
_Avoid_: smoothed weight, filtered series

**Glance**:
The trend's end value and its weekly rate, as of the last entry day.
_Avoid_: summary

**Picture**:
Everything the pages know about the record, derived from one smoothing of all entries: the trend, the glance, the trend by day, the recent head, the whole-record weights, and the earliest pickable day.
_Avoid_: projection, view, snapshot

**Trail**:
The append-only record of events the tracker keeps beside the record, read only as the KPI report. Travels with the record: part of the working copy, of any replica, and of the document.
_Avoid_: telemetry store, log, audit log

**Event**:
One row on the trail: when it was stamped, which name it carries, and the payload its emitter gave it. Names come from a closed vocabulary; routes decide when an event is marked (ADR-009).
_Avoid_: telemetry, metric, signal (the beacon's body is a signal until it passes the vocabulary gate and becomes an event)

**KPI report**:
The trail's counters, framed as all-time or as the rolling week ending today, plus the speed summary. A pure derivation of the events and the day it is read on (ADR-015).
_Avoid_: stats, metrics, dashboard

**Document**:
The one shape in which a record and its trail are written down. The working copy, a replica and an export are all the same document.
_Avoid_: file, blob, dump, JSON
