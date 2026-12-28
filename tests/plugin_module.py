"""The plugin under test: the `desktop-mcp-bridge/` package, whose folder name is not an importable module name."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

_spec = spec_from_file_location('bridge_plugin', Path(__file__).resolve().parents[1] / 'desktop-mcp-bridge' / '__init__.py')
plugin = module_from_spec(_spec)
_spec.loader.exec_module(plugin)
