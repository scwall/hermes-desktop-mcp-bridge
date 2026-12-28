<p align="center"><img src="docs/banner.jpg" alt="Hermès portant une clé d'un atelier vers un temple lointain"></p>

<h1 align="center"><img src="docs/logo.png" alt="" width="96"><br>MCP locaux</h1>

<p align="center"><b>Les serveurs MCP de ton poste, pour tes agents Hermes qui tournent ailleurs.</b><br>
<a href="README.md">English</a></p>

Mes agents tournent sur un NAS. Mes serveurs MCP (mon navigateur avec Playwriter, mon IDE, mes outils de travail) sont sur le PC d'où je leur parle. Ce plugin permet à un agent distant de voir puis d'appeler ces outils MCP locaux, en passant par la fenêtre Hermes Desktop qui affiche la discussion. Aucun port ouvert, aucun service permanent, aucun tunnel.

## Comment ça marche

1. **Tu décides, sur ton poste.** Dans Paramètres ▸ Plugins ▸ MCP locaux, chaque agent distant a sa ligne et chaque serveur MCP local son interrupteur. L'interrupteur donne tous les outils du serveur ; « Détail » permet de n'en cocher qu'une partie.

   ![La page de réglages : une ligne par agent, un interrupteur par serveur, des outils cochés un par un](docs/settings.png)

2. **L'agent demande.** Il a trois outils : un pour voir ce que tu lui as donné, un pour lire le schéma d'un outil, un pour l'appeler.
3. **Ta fenêtre répond.** La demande passe par la connexion que Hermes Desktop a déjà avec l'agent. La fenêtre vérifie ton choix, exécute l'outil sur ton poste et renvoie le résultat. Tout ce que tu n'as pas coché est refusé.
4. **Tu gardes la main.** Une barre au-dessus de la zone de saisie rappelle ce que l'agent affiché peut appeler, avec « Régler » et « Révoquer ».

   ![La barre au-dessus de la zone de saisie](docs/composer-bar.png)

Les captures viennent du laboratoire de test (un serveur de test `notes` à deux outils) et sont en anglais. L'interface suit la langue de Hermes Desktop : anglais par défaut (« Local MCP »), français fourni (« MCP locaux »).

## Ce qu'il peut faire, sans détour

- Il exécute des outils MCP sur ton poste pour le compte d'un agent qui tourne sur une autre machine. Un outil coché est appelé sans confirmation à chaque appel, y compris les outils qui modifient quelque chose.
- Le résultat de chaque appel (texte, 64 000 caractères au plus) est envoyé à cet agent et reste dans l'historique de la discussion ; il arrive donc aussi chez le fournisseur du modèle de cet agent.
- Il n'ouvre aucun port et ne lance aucun service. Les demandes passent par la connexion que Hermes Desktop a déjà. Rien n'est servi tant qu'aucune fenêtre n'affiche cet agent.
- Il range tes choix dans le stockage local de Hermes Desktop, sur ton poste uniquement. Il ne lit aucun identifiant, n'envoie aucune télémétrie et ne télécharge rien.
- Rien n'est donné par défaut : un agent n'a aucun outil tant que tu n'en allumes pas un, et un outil ajouté plus tard à un serveur n'est pas donné automatiquement.

Testé sous Linux, entre deux machines Linux, avec Hermes 1.1.2. Windows et macOS ne sont pas testés.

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

Le plugin est le dossier `desktop-mcp-bridge/` de ce dépôt : `__init__.py` pour l'agent et pour le poste, `desktop/plugin.js` pour la fenêtre. Les tests ne font pas partie du paquet installé.

Sur la machine où tourne l'agent, dans chaque profil qui doit pouvoir demander :

```sh
hermes -p <profil> plugins install scwall/hermes-desktop-mcp-bridge/desktop-mcp-bridge --enable
```

Sur le poste, dans le profil local dont tu veux partager les MCP :

```sh
hermes plugins install scwall/hermes-desktop-mcp-bridge/desktop-mcp-bridge --enable
```

Puis, dans Hermes Desktop sur le poste, Ctrl+K ▸ « Reload desktop plugins » et activer « MCP locaux » dans les plugins. Si l'entrée n'apparaît pas, copier la moitié fenêtre à la main :

```sh
mkdir -p ~/.hermes/desktop-plugins/desktop-mcp-bridge
cp ~/.hermes/plugins/desktop-mcp-bridge/desktop/plugin.js ~/.hermes/desktop-plugins/desktop-mcp-bridge/plugin.js
```

Les outils de l'agent n'apparaissent que dans une nouvelle discussion.

## Désinstallation

`hermes -p <profil> plugins remove desktop-mcp-bridge` sur chaque machine, et suppression de `~/.hermes/desktop-plugins/desktop-mcp-bridge/` sur le poste. Les choix enregistrés restent dans le stockage local de Hermes Desktop (clé `hermes.plugin.desktop-mcp-bridge.grants`) ; Éteindre les interrupteurs avant de désinstaller les efface.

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
