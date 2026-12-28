# MCP locaux — les MCP du poste pour tes agents distants

[English](README.md)

L'interface suit la langue de Hermes Desktop : anglais par défaut (« Local MCP »), français fourni (« MCP locaux »).

Un agent qui tourne sur une autre machine (par exemple un NAS) peut voir puis appeler les outils MCP installés sur le poste d'où tu lui parles. Tout passe par la fenêtre Hermes Desktop qui affiche la discussion : pas de port ouvert, pas de service permanent, pas de Kanban.

![La page de réglages MCP locaux](docs/settings.png)

Une ligne par agent, un interrupteur par serveur MCP du poste (ici un serveur de test à deux outils ; capture en anglais).

## Ce que voit l'agent

Trois outils, dans le jeu `desktop_mcp` :

- `desktop_mcp_inventory` : les serveurs que tu as donnés à cet agent. Sans rien de coché, il répond tout de suite `no_grant` et l'agent te renvoie vers les réglages ; rien ne s'ouvre dans la discussion.
- `desktop_mcp_tools` : les outils cochés d'un serveur (nom, description, lecture seule ou non, empreinte). Avec un nom d'outil, donne aussi son schéma de paramètres.
- `desktop_mcp_call` : appelle un outil coché.

L'agent ne voit pas les serveurs du poste comme des outils à lui : Hermes fige la liste des outils au début d'une discussion.

## Donner des outils à un agent

Dans Hermes Desktop, sur le poste : Paramètres ▸ Plugins ▸ MCP locaux (ou Ctrl+K, « MCP locaux : choisir les outils des agents »). La page liste les agents, une ligne chacun, rangés par machine. Sur chaque ligne, un interrupteur par serveur MCP du poste donne tous ses outils ; « Détail » permet de n'en cocher qu'une partie. Chaque changement est enregistré tout de suite.

Les serveurs proposés sont ceux du profil local `default` du poste (ou de son seul profil).

- Le choix vaut pour cet agent, dans toutes ses discussions ouvertes depuis ce poste, pour tous les outils cochés, y compris ceux qui modifient, sans confirmation à chaque appel.
- Il est rangé sur le poste, dans le stockage du plugin de Hermes Desktop, jamais sur la machine de l'agent. Il survit au redémarrage. Désactiver le plugin arrête tout appel sans effacer le choix.
- La page liste les agents des autres machines connectées, plus celui affiché à l'écran. Un autre agent, ou le même agent vu depuis un autre poste, n'a rien tant que tu ne lui as rien coché.
- Une barre « MCP locaux : … » au-dessus de la zone de saisie rappelle ce que l'agent affiché peut appeler, avec « Régler » et « Révoquer ».
- La mention « lecture seule », « modifie » ou « inconnu » vient du serveur MCP lui-même. « Inconnu » ne veut pas dire sans risque.
- Si la définition d'un outil change après ton choix, son appel est refusé jusqu'à ce que tu le redonnes. Un outil ajouté plus tard au serveur n'est pas donné d'office.
- Une demande n'est servie que si la fenêtre est ouverte sur cet agent.

Limite assumée : ouvrir toi-même la discussion ne protège pas de ce que l'agent fait pendant qu'elle tourne. Si sa machine est compromise, ou s'il suit une consigne piégée lue sur une page web, il peut appeler les outils cochés tant qu'une fenêtre est ouverte sur lui. Ne coche que ce que tu accepterais de voir appelé sans toi.

## Ce qui quitte le poste

Les noms des serveurs donnés, les noms, descriptions et schémas des outils cochés, et le résultat de chaque appel (texte, 64 000 caractères au plus). Ces éléments restent dans l'historique de la discussion. Les commandes, arguments de lancement, variables d'environnement et serveurs non cochés ne partent pas.

Un appel dont la réponse se perd est rendu `unknown` : il a peut-être eu lieu. Il n'est jamais relancé automatiquement.

## Installation

Cloner ce dépôt. Le paquet est unifié : `__init__.py` pour l'agent et pour le poste, `desktop/plugin.js` pour la fenêtre.

Sur la machine où tourne l'agent, dans chaque profil qui doit pouvoir demander :

```sh
mkdir -p ~/.hermes/profiles/<profil>/plugins/mcp-local
cp {plugin.yaml,__init__.py} ~/.hermes/profiles/<profil>/plugins/mcp-local/
hermes -p <profil> plugins enable mcp-local --no-allow-tool-override
```

Sur le poste, dans le profil local dont tu veux partager les MCP, puis pour la fenêtre :

```sh
mkdir -p ~/.hermes/plugins/mcp-local ~/.hermes/desktop-plugins/mcp-local
cp {plugin.yaml,__init__.py} ~/.hermes/plugins/mcp-local/
hermes plugins enable mcp-local --no-allow-tool-override
cp desktop/plugin.js ~/.hermes/desktop-plugins/mcp-local/plugin.js
```

Puis Ctrl+K ▸ « Reload desktop plugins » et activer « MCP locaux » dans les plugins de Hermes Desktop. Les outils de l'agent n'apparaissent que dans une nouvelle discussion.

## Désinstallation

`hermes -p <profil> plugins remove mcp-local` sur chaque machine, et suppression de `~/.hermes/desktop-plugins/mcp-local/` sur le poste. Les choix enregistrés restent dans le stockage local de Hermes Desktop (clé `hermes.plugin.mcp-local.grants`) ; Éteindre les interrupteurs avant de désinstaller les efface.

## Tests

```sh
python3 -B -m unittest discover -s tests -v
node --test tests/settings.browser.mjs
```

`python3` doit être celui de l'environnement Hermes. Le test de fenêtre attend `ESBUILD_MODULE`, `PLAYWRIGHT_MODULE`, `REACT_NODE_MODULES` et `CHROMIUM_EXECUTABLE`, et utilise un SDK simulé : il ne remplace pas un essai dans Hermes Desktop.

Laboratoire sans poste réel ni modèle (Linux) : le vrai Hermes Desktop installé, dans un espace réseau isolé, avec un profil jetable et un serveur MCP stdio de test.

```sh
PLAYWRIGHT_CORE=<dossier playwright-core> HERMES_PYTHON=<python de l'environnement Hermes> bash tests/electron.sh
```

Il joue la page de réglages, la liste, un appel, les refus, la révocation et le rechargement, et laisse des captures dans `.lab/`. Les deux moitiés du plugin y partagent un seul profil et une RPC de laboratoire tient la place du modèle : il ne prouve ni le trajet entre deux machines, ni l'appel par un vrai agent.

## Licence

[MIT](LICENSE)
