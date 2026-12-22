---
title: "runtimeClassName n'est qu'une chaîne de caractères"
description: "Ce qui se passe vraiment entre une ligne dans la spec d'un Pod et un conteneur isolé : de l'API server à containerd, au shim, à gVisor et à urunc."
bannerAlt: "Trois couches empilées, reliées par une ligne qui part de runtimeClassName: urunc et descend jusqu'à la dernière"
---

Vous ajoutez `runtimeClassName: gvisor` à un Pod et vous pensez qu'il tourne
désormais dans un bac à sable. Kubernetes ne le vérifie jamais. Pour l'API
server, cette valeur n'est qu'un nom, et c'est le nœud qui décide si elle veut
dire quelque chose.

L'article, en anglais, suit ce nom jusqu'au bout :

- ce que l'admission fait d'une RuntimeClass, et ce qu'elle ne contrôle pas
- comment containerd passe du handler à un shim et à un binaire
- pourquoi il y a un seul shim par Pod, et comment le voir avec `crictl` et `ps`
- les erreurs qui apparaissent quand le cluster et le nœud ne sont pas d'accord
- comment urunc fait tourner un unikernel et un conteneur classique dans le même Pod
- une politique d'admission qui refuse les Pods sans bac à sable, et ses limites

Tout tourne sur un seul cluster kind. Les scripts, y compris ceux qui cassent
des choses exprès, sont dans [runtimeclass-lab](https://github.com/mella7/runtimeclass-lab).
