---
title: "runtimeClassName is just a string"
pubDate: 2026-12-21
description: "What really happens between a line in your Pod spec and a sandboxed container: from the API server to containerd, the shim, gVisor and urunc."
link: "https://medium.com/@mella7/runtimeclassname-is-just-a-string-b7c0a5eb2ee1"
minutes: 16
categories: ["kubernetes", "containerd", "gvisor", "urunc", "security"]
banner: "banners/runtimeclassname-is-just-a-string"
bannerAlt: "Three stacked layers with one line running from runtimeClassName: urunc down to the last one"
---

You add `runtimeClassName: gvisor` to a Pod and assume it now runs in a
sandbox. Kubernetes never checks. To the API server that value is just a name,
and whether it means anything is decided on the node.

The article follows that name all the way down:

- what admission does with a RuntimeClass, and what it leaves unchecked
- how containerd turns the handler into a shim and a runtime binary
- why there is one shim per Pod, and how to see it with `crictl` and `ps`
- the errors you get when the cluster and the node disagree
- how urunc runs a unikernel and a normal container in the same Pod
- an admission policy that refuses Pods without a sandbox, and where it falls short

Everything runs on one kind cluster. The scripts, including the ones that break
things on purpose, are in [runtimeclass-lab](https://github.com/mella7/runtimeclass-lab).
