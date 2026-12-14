"""The argon2 parameters the whole test process hashes with (test-argon2-params D3).

The argon2-cffi lower bounds: ``time_cost >= 1`` and ``memory_cost >= 8 * parallelism``.
"""

from app.core.passwords import HashingParameters

LOW_COST_HASHING = HashingParameters(time_cost=1, memory_cost=8, parallelism=1)
"""Cheap enough that a hash or a verification takes single-digit milliseconds."""
