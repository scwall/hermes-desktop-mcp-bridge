"""The plugin under test: the package at the repository root, whatever its folder is called."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

_spec = spec_from_file_location('mcp_local_plugin', Path(__file__).resolve().parents[1] / '__init__.py')
plugin = module_from_spec(_spec)
_spec.loader.exec_module(plugin)
