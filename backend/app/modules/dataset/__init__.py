"""Dataset module: imported source files, sealed dataset versions and their items.

Public and protected content live in two tables (dictionary §四). The module has no endpoint
of its own: the task module imports a dataset when a task is created and reads its lineage.
"""
