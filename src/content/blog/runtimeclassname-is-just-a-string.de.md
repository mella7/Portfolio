---
title: "runtimeClassName ist nur ein String"
description: "Was zwischen einer Zeile in der Pod-Spec und einem abgeschotteten Container wirklich passiert: vom API-Server über containerd und den Shim bis zu gVisor und urunc."
bannerAlt: "Drei gestapelte Ebenen, eine Linie führt von runtimeClassName: urunc bis zur untersten"
---

Man schreibt `runtimeClassName: gvisor` in einen Pod und geht davon aus, dass er
jetzt in einer Sandbox läuft. Kubernetes prüft das nie. Für den API-Server ist
der Wert nur ein Name, und ob er etwas bedeutet, entscheidet sich auf dem Node.

Der Artikel (auf Englisch) verfolgt diesen Namen bis ganz nach unten:

- was die Admission mit einer RuntimeClass macht und was sie ungeprüft lässt
- wie containerd aus dem Handler einen Shim und ein Runtime-Binary macht
- warum es pro Pod nur einen Shim gibt und wie man das mit `crictl` und `ps` sieht
- welche Fehler kommen, wenn Cluster und Node sich nicht einig sind
- wie urunc einen Unikernel und einen normalen Container im selben Pod startet
- eine Admission Policy, die Pods ohne Sandbox ablehnt, und wo sie an Grenzen stößt

Alles läuft auf einem einzigen kind-Cluster. Die Skripte, auch die, die absichtlich
etwas kaputt machen, liegen in [runtimeclass-lab](https://github.com/mella7/runtimeclass-lab).
